import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { SourceDebugger } from '../src/main/debug/source-debugger';
import { applyRecordedExplore, parseExploreEntries, parseRecordingDraft, recordingPrompt, selectRecordingKnowledge } from '../src/shared/sourceRecorder';
import { buildRecordingKnowledge } from '../src/main/ai/recordingKnowledge';
import { recordedFormSearch } from '../src/main/recordedSearch';

test('只有发现页也能生成草稿，并合并到现有阅读源', () => {
  const base = 'https://example.org';
  const fields = { bookList: '@css:li', name: '@css:a@text', bookUrl: '@css:a@href' };
  const ranking = { title: '总榜', page: { url: base + '/rank', method: 'GET', status: 200, structure: 'ul li' } };
  assert.match(recordingPrompt({}, '', '', [ranking])[0].content, /只为阅读书源补写发现列表规则/);
  assert.throws(
    () => parseRecordingDraft('{}', base, undefined, [ranking], [], undefined, true),
    /没有生成 ruleExplore\.bookList/,
  );
  const draft = parseRecordingDraft(JSON.stringify({ ruleExplore: fields }), base, undefined, [ranking], [], undefined, true);
  assert.equal(JSON.parse(draft).searchUrl, '');
  const source = {
    bookSourceName: '现有书源', bookSourceUrl: base, enabled: true,
    searchUrl: '/search?q={{key}}', ruleSearch: fields,
    ruleToc: {chapterList: '@css:ul.toc > li'},
    ruleContent: {content: '@css:article@text'},
  };
  const result = JSON.parse(applyRecordedExplore(JSON.stringify(source), draft));
  assert.deepEqual(result, { ...source, exploreUrl: '总榜::/rank', ruleExplore: fields, enabledExplore: true });
  assert.throws(() => applyRecordedExplore(JSON.stringify({ ...source, bookSourceUrl: 'https://other.example' }), draft), /同站点/);
  assert.throws(
    () => applyRecordedExplore(JSON.stringify(source), JSON.stringify({ bookSourceUrl: base, exploreUrl: '总榜::/rank' })),
    /缺少 ruleExplore.bookList/,
  );
});

test('录制按阶段引用整合后的 Legado 知识库', () => {
  const knowledge = buildRecordingKnowledge(
    readFileSync('docs/Legado书源知识库.md', 'utf8'),
  );
  assert.equal(knowledge.name, 'Legado书源知识库.md');
  assert.ok(Object.values(knowledge.stages ?? {}).every(Boolean));
  const page = { url: 'https://example.org', method: 'GET', status: 200, structure: 'main' };
  const searchOnly = selectRecordingKnowledge(knowledge, { search: page }, false);
  assert.match(searchOnly, /application\/x-www-form-urlencoded/);
  assert.match(searchOnly, /单本直跳详情，多本返回列表/);
  assert.doesNotMatch(searchOnly, /^## (发现|目录)$/m);
  const searchAndExplore = selectRecordingKnowledge(knowledge, { search: page }, true);
  assert.match(searchAndExplore, /^## 发现$/m);
  assert.match(searchAndExplore, /侧栏推荐/);
  assert.doesNotMatch(searchAndExplore, /^## 正文$/m);
  assert.match(selectRecordingKnowledge(knowledge, { next: page }, false), /^## 正文分页$/m);
});

test('发现入口可批量录入，页面样本仅用于生成列表规则', () => {
  const base = 'https://example.org';
  const entries = parseExploreEntries([
    '分类甲::/category/1_{{page}}.html',
    '分类乙::/category/2_1.html',
    '总排行::/rank?sort=allvisit&page={{page}}',
  ].join('\n'), base);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].url, base + '/category/1_{{page}}.html');
  assert.equal(entries[2].url, base + '/rank?sort=allvisit&page={{page}}');
  assert.throws(() => parseExploreEntries('站外::https://elsewhere.example/rank', base), /第 1 行/);
  const fields = { bookList: '@css:li', name: '@css:a@text', bookUrl: '@css:a@href' };
  const reply = JSON.stringify({
    bookSourceName: '测试', bookSourceUrl: base, searchUrl: '/search?q={{key}}',
    ruleSearch: fields, ruleExplore: fields, exploreUrl: '猜测::/unknown',
  });
  const sample = { title: '仅用于采样', page: {
    url: base + '/category/1_1.html', method: 'GET', status: 200, structure: 'ul li',
  } };
  const draft = JSON.parse(parseRecordingDraft(reply, base, undefined, [sample], entries));
  assert.equal(draft.exploreUrl, '分类甲::/category/1_{{page}}.html\n分类乙::/category/2_1.html\n总排行::/rank?sort=allvisit&page={{page}}');
  assert.equal(draft.enabledExplore, true);
  assert.deepEqual(draft.ruleExplore, fields);
  const capturedRanking = { ...sample, title: '新书榜', page: { ...sample.page, url: base + '/rank?sort=new' } };
  const mixed = JSON.parse(parseRecordingDraft(reply, base, undefined, [sample, capturedRanking], entries));
  assert.equal(mixed.exploreUrl, draft.exploreUrl + '\n新书榜::/rank?sort=new');
  const noSample = JSON.parse(parseRecordingDraft(reply, base, undefined, [], entries));
  assert.equal(noSample.exploreUrl, draft.exploreUrl);
  assert.equal(noSample.enabledExplore, false);
  assert.equal(noSample.ruleExplore, undefined);
});

test('录制保留 GBK 搜索 POST，草稿不能把它改写成 GET', async (t) => {
  const recordedBody = 'submit=%CB%D1%CB%F7&searchkey=%D1%C7%C4%AA%C0%EF%D1%C7';
  const seen: Array<[string, string, string]> = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    seen.push([req.method!, req.url!, body]);
    if (req.url === '/search') {
      if (req.method !== 'POST' || body !== recordedBody) {
        res.writeHead(400).end();
        return;
      }
      res.writeHead(302, { Location: '/detail' }).end();
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<ul><li><a href="/detail">模拟书名</a></li></ul>');
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as {port: number}).port;
  const form = 'application/x-www-form-urlencoded';
  const keyword = '亚莫里亚';
  const searchUrl = recordedFormSearch(base + '/search', recordedBody, form, keyword);
  assert.throws(() => recordedFormSearch(base + '/search', recordedBody + '&token=private', form, keyword));
  const result = parseRecordingDraft(JSON.stringify({
    bookSourceName: '模拟书源', bookSourceUrl: base, searchUrl: '/wrong?key={{key}}',
    ruleSearch: { bookList: '@css:li', name: '@css:a@text', bookUrl: '@css:a@href' },
  }), base + '/detail', searchUrl);
  const app = new SourceDebugger(JSON.parse(result));
  const search = await app.debugSearch(keyword);
  assert.equal(search.success, true, search.error);
  assert.equal(search.parsedItems?.length, 1);
  assert.deepEqual(seen, [['POST', '/search', recordedBody], ['GET', '/detail', '']]);
});

test('录制草稿拒绝空搜索、数组和缺少详情链接的规则', () => {
  const bookSourceUrl = 'https://example.org';
  for (const ruleSearch of [{}, [], { bookList: 'li', name: 'a@text' }]) {
    const source = { bookSourceName: '示例', bookSourceUrl, searchUrl: '/s', ruleSearch };
    assert.throws(() => parseRecordingDraft(JSON.stringify(source), bookSourceUrl));
  }
});

test('目录预处理、章节属性与标题脚本', async (t) => {
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(req.url === '/toc' ? '<ul><li><a href="/1">开篇</a><time>今天</time><i>1</i><b>0</b></li></ul>' : '');
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as {port: number}).port;
  const app = new SourceDebugger({
    bookSourceUrl: base, bookSourceName: '测试',
    ruleToc: {
      preUpdateJs: 'book.tocUrl = "/toc"',
      chapterList: '@css:li', chapterName: '@css:a@text', chapterUrl: '@css:a@href',
      formatJs: '(index + 1) + "." + title',
      updateTime: '@css:time@text', isVip: '@css:i@text', isPay: '@css:b@text',
    },
  });
  const result = await app.debugToc(base + '/original');
  assert.equal(result.success, true, result.error);
  assert.deepEqual(result.parsedItems, [
    { name: '1.开篇', url: base + '/1', updateTime: '今天', isVip: true, isPay: false },
  ]);
});
