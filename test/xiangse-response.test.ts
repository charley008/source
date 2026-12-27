import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine } from '../src/main/debug/xiangse/engine';
import { Network } from '../src/main/debug/xiangse/network';

async function detail(raw: string, status = 200) {
  const engine = new Engine(new Network(async (_, url) => ({ raw, status, final: url })));
  return engine.page({
    id: 'fixture', alias: '测试', action: 'bookDetail', page: 1,
    revision: 1, query: {}, filters: {}, keyword: '', path: [], replay: false,
    source: { bookDetail: {
      host: 'https://example.org', requestInfo: '/detail', bookName: '//h1/text()',
      webView: 1, webViewJs: 'document.documentElement.outerHTML',
    } },
  });
}

test('香色：验证脚本页保留原始响应并报告错误', async () => {
  const raw = '<title>Loading...</title><script>if(navigator.webdriver)document.body.innerHTML="Access denied."</script>';
  const page = await detail(raw);
  assert.match(page.error || '', /脚本验证页/);
  assert.equal(page.raw, raw);
  assert.equal(page.request.transport, 'WebView');
  assert.equal(page.request.status, 200);
});

test('香色：正常空页和 HTTP 错误仍分别处理', async () => {
  const empty = await detail('<title>Loading...</title><body></body>');
  assert.equal(empty.error, undefined);
  assert.equal(empty.reason, '合法空结果');
  assert.match((await detail('Forbidden', 403)).error || '', /HTTP 403/);
});
