/** @jest-environment node */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Engine } from '../main/debug/xiangse/engine';
import { script } from '../main/debug/xiangse/script';
import { encode, decode } from '../main/debug/xiangse/codec';
import {
  Page,
  Task,
  documentOf,
  withValidConfig,
  edited,
  parseDraft,
  report,
  redact,
} from '../shared/xiangse';
import { detectSourceFormat } from '../renderer/types';
import iconv from 'iconv-lite';

let host: string;
let requests: string[] = [];
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const url = req.url!;
  requests.push(url + ' ' + body);
  const send = (s: string) => res.end(s);
  if (url === '/headers')
    return send(
      '<li>' +
        req.headers['x-global'] +
        '-' +
        req.headers['x-local'] +
        '-' +
        req.headers['x-step'] +
        '</li>',
    );
  if (url === '/notice') {
    send('<title>信息提示</title><b>您来自的链接不存在</b>');
    return;
  }
  if (url === '/go') {
    res.writeHead(302, {
      Location: '/sub/start',
      'Set-Cookie': 'session=private; Path=/',
    });
    res.end();
    return;
  }
  if (url === '/sub/start') {
    res.setHeader('Content-Type', 'text/html;charset=gbk');
    res.end(
      iconv.encode(
        '<a href="book">甲' + (req.headers.cookie || '') + '</a>',
        'gbk',
      ),
    );
    return;
  }
  if (url === '/post') {
    send(
      JSON.stringify({
        rows: [
          [1, 2, 3],
          [3, 4, 5],
          [3, 4, 5],
        ][Number(body.slice(-1)) - 1].map((id) => ({
          id,
          names: ['甲', '乙'],
        })),
      }),
    );
    return;
  }
  if (url === '/search') {
    send('<li><a href="/a">甲</a></li><li><a href="/b">乙</a></li>');
    return;
  }
  if (url === '/b') {
    send('<b id="42">乙</b>');
    return;
  }
  if (url === '/two') {
    send('<article>丙</article><a href="/other">下一章</a>');
    return;
  }
  if (url === '/one') {
    send('<article>甲<br>乙</article><a href="/two">下一页</a>');
    return;
  }
  send(
    '<a href="bad">导航</a><div id="list"><dl><dd><a href="/one">甲</a></dd><dd><a href="/two">乙</a></dd></dl></div>',
  );
});
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  host = 'http://127.0.0.1:' + (server.address() as any).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  requests = [];
});
const chapterList = {
  list: "//div[@id='list']/dl/dd",
  title: '//a/text()',
  url: '//a/@href',
};
const task = (patch: Partial<Task> = {}): Task => ({
  id: 'test',
  alias: '甲',
  action: 'chapterList',
  source: { sourceUrl: host, chapterList },
  query: { detailUrl: host + '/list' },
  page: 1,
  path: [],
  keyword: '',
  filters: {},
  revision: 1,
  replay: false,
  ...patch,
});
test('A02 A10 同站分离与格式识别', () => {
  const data = {
    甲: { sourceUrl: host, chapterList },
    乙: { sourceUrl: host, chapterList, extra: [null, 1, '2'] },
  };
  const doc = documentOf(data);
  const after = edited(doc, '甲', JSON.stringify({ 丙: data.甲 }));
  expect(after.ids.丙).toEqual(doc.ids.甲);
  expect(after.data.乙).toEqual(data.乙);
  expect(
    [data, { ruleSearchUrl: 'a' }, { ruleSearch: {} }, {}, null].map(
      detectSourceFormat,
    ),
  ).toEqual(['xiangse', 'yiciyuan', 'legado', 'unknown', 'unknown']);
  expect(() => parseDraft('{\n"a:1}')).toThrow('第 2 行');
  expect(JSON.parse(decode(encode(JSON.stringify(after.data))))).toEqual(
    after.data,
  );
  expect(() => decode(Buffer.alloc(7))).toThrow('损坏');
});
test('HTTP 200 站点提示不能当作正常末页', async () => {
  const p = await new Engine().page(
    task({ query: { detailUrl: host + '/notice' } }),
  );
  expect(p.error).toContain('您来自的链接不存在');
  expect(p.reason).toBe('执行失败');
  expect(p.traces[0].count).toBe(0);
});
test('A03 同行 XPath、根链接、合法空与语法错误', async () => {
  const engine = new Engine();
  const p = await engine.page(task());
  expect(p.rows).toEqual([
    { title: '甲', url: host + '/one' },
    { title: '乙', url: host + '/two' },
  ]);
  const alt = async (list: string) =>
    engine.page(
      task({
        source: { chapterList: { list, title: '//text()', url: '//@href' } },
        replay: true,
      }),
    );
  expect((await alt('//dd/a')).rows).toEqual(p.rows);
  expect((await alt('//nosuch')).reason).toBe('合法空结果');
  expect((await alt('//dd[')).error).toContain('chapterList.list');
});
test('A04 第二本、详情 ID、目录 POST、选中章节', async () => {
  const source = {
    sourceUrl: host,
    searchBook: {
      requestInfo: '/search',
      list: '//li',
      detailUrl: '//a/@href',
      bookName: '//a',
    },
    bookDetail: { id: '//b/@id' },
    chapterList: {
      ...chapterList,
      requestInfo: { url: '/list', POST: true, httpParams: { bid: '%@id' } },
    },
    chapterContent: { content: '//article' },
  };
  const go = (action: Task['action'], query = {}) =>
    new Engine().page(task({ source, action, query }));
  const book = (await go('searchBook')).rows[1];
  const detail = (await go('bookDetail', book)).rows[0];
  const toc = await go('chapterList', { ...book, ...detail });
  expect(requests[2]).toBe('/list bid=42');
  expect((await go('chapterContent', toc.rows[1])).rows[0].content).toBe('丙');
  expect((await go('chapterList', book)).error).toContain('id');
});
test('A05 A06 POST、下标、部分与完整重复、请求循环', async () => {
  const source = {
    sourceUrl: host,
    chapterList: {
      requestInfo:
        '@js:return {url:"/post",POST:true,httpParams:{p:params.pageIndex}}',
      list: '$.rows[*]',
      id: 'id',
      title: '@path:no||@path:names[1]',
      last: 'names[-1]',
      first: '$.names[0]',
    },
  };
  const engine = new Engine();
  const pages: Page[] = [];
  for (let page = 1; page <= 3; page++)
    pages.push(await engine.page(task({ source, page }), pages));
  expect(pages.map((p) => p.duplicates.filter(Boolean).length)).toEqual([
    0, 1, 3,
  ]);
  expect(pages[2].repeat).toBe(2);
  expect(pages[0].rows[0]).toMatchObject({
    title: '甲',
    last: '乙',
    first: '甲',
  });
  expect(new Set(pages.flatMap((p) => p.ids)).size).toBe(5);
  expect((await engine.page(task({ source, page: 1 }), pages)).loop).toBe(1);
  expect(requests).toHaveLength(3);
});
test('A07 保留段落，拦截下一章及 #', async () => {
  const engine = new Engine();
  const t = task({
    action: 'chapterContent',
    source: {
      chapterContent: { content: '//article', nextPageUrl: '//a/@href' },
    },
    query: { url: host + '/one' },
  });
  const a = await engine.page(t);
  const b = await engine.page({ ...t, next: a.next, page: 2 }, [a]);
  expect([a.rows[0].content, b.rows[0].content]).toEqual(['甲\n乙', '丙']);
  expect(b.next).toBe('');
  expect((await engine.page({ ...t, next: '#end' })).reason).toContain('末页');
  expect(requests).toHaveLength(2);
});
test('A08 重定向、编码、Cookie 隔离、零网络回放及脱敏', async () => {
  const e = new Engine();
  const t = task({
    query: {},
    source: {
      sourceUrl: host,
      chapterList: {
        requestInfo: '/go',
        list: '//a',
        title: '//text()',
        url: '//@href',
      },
    },
  });
  const first = await e.page(t);
  expect(first.rows[0]).toEqual({
    title: '甲session=private',
    url: host + '/sub/book',
  });
  t.replay = true;
  t.source.chapterList.title = '//text()||@replace:甲';
  expect((await e.page(t)).rows[0].title).toBe('session=private');
  t.source.chapterList.requestInfo = '/go?token=private';
  expect((await e.page(t)).reason).toBe('回放失败');
  expect(requests).toHaveLength(2);
  expect(redact('?token=private')).not.toContain('private');
  expect(JSON.stringify(report([first]))).not.toContain('private');
  t.source.chapterList.title = '//text()';
  t.source.chapterList.requestInfo = '/sub/start';
  expect((await e.page({ ...t, replay: false, id: 'new' })).rows[0].title).toBe(
    '甲',
  );
});
test('A09 隔离、超时、恢复、直接与后处理 JS', async () => {
  await expect(script('while(true){}', {}, {})).rejects.toThrow('超时');
  await expect(script('return nativeTool.get()', {}, {})).rejects.toThrow(
    '未支持',
  );
  await expect(script('return process.pid', {}, {})).rejects.toThrow(
    '脚本错误',
  );
  const e = new Engine();
  const t = task({
    action: 'bookDetail',
    source: {
      bookDetail: {
        raw: '@js:return result.includes("导航")',
        name: '//dd[1]/a||@js:function functionName(config,params,result){return result+"!"}',
        miss: '//missing||@js:return typeof result',
      },
    },
  });
  expect((await e.page(t)).rows[0]).toEqual({
    raw: true,
    name: '甲!',
    miss: 'undefined',
  });
  t.source.bookDetail.requestInfo =
    '@js:return {url:result,webView:1,webViewJs:"unsupported"}';
  expect((await e.page(t)).reason).toBe('能力未支持');
});
if (process.env.XS_SAMPLE)
  test('A11 已知 XBS 与 JSON 双向逐字节对照', () => {
    const base = process.env.XS_SAMPLE!;
    const json = readFileSync(base + '.json', 'utf8'),
      xbs = readFileSync(base + '.xbs');
    expect(decode(xbs)).toBe(json);
    expect(encode(json).equals(xbs)).toBe(true);
  });
test('模块 JS 和实际请求分层继承全局请求头', async () => {
  for (const action of [
    'searchBook',
    'bookWorld',
    'bookDetail',
    'chapterList',
    'chapterContent',
  ] as const) {
    const key =
      action === 'chapterContent'
        ? 'content'
        : action === 'chapterList'
          ? 'title'
          : 'bookName';
    const rule = {
      httpHeaders: { 'x-local': 'B' },
      requestInfo:
        "@js:return {url:config.host+'/headers',httpHeaders:{'X-Step':config.httpHeaders['X-Global']}}",
      list: '//li',
      [key]:
        "@js:return config.httpHeaders['X-Global']+config.httpHeaders['X-Local']",
    };
    const source = {
      sourceUrl: host,
      httpHeaders: { 'X-Global': 'A', 'X-Local': 'old' },
      [action]: rule,
    };
    const page = await new Engine().page(task({ action, source }));
    expect(page.raw).toContain('A-B-A');
    expect(page.rows[0]?.[key]).toBe('AB');
  }
});
test('只补齐主动作和分类叶节点的 validConfig', () => {
  const original = {
    chapterList,
    bookDetail: { validConfig: 'custom' },
    bookWorld: { 分组: { 玄幻: { actionID: 'bookWorld' } } },
    relatedWord: { actionID: 'relatedWord' },
  };
  const source = withValidConfig(original);
  expect(source.chapterList.validConfig).toBe('');
  expect(source.bookDetail.validConfig).toBe('custom');
  expect(source.bookWorld.分组.玄幻.validConfig).toBe('');
  expect(source.bookWorld.分组).not.toHaveProperty('validConfig');
  expect(source.relatedWord).toEqual(original.relatedWord);
  expect(original.chapterList).not.toHaveProperty('validConfig');
});
