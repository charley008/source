import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { SourceDebugger } from '../src/main/debug/source-debugger';
import { parseRecordingDraft } from '../src/shared/sourceRecorder';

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
