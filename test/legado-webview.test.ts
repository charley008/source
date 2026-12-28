import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SourceDebugger } from '../src/main/debug/source-debugger';
import type { WebViewOptions } from '../src/main/debug/electron-webview';

test('Legado keeps the final detail URL and forwards WebView options across stages', async () => {
  const browser = require('../src/main/debug/electron-webview');
  const http = require('../src/main/debug/http-client');
  const original = browser.renderElectronWebView;
  const request = http.httpRequest;
  const calls: WebViewOptions[] = [];
  const root = 'https://example.org';
  const detail = root + '/read/123/';
  const script = "document.querySelector('#list').outerHTML";
  const config = JSON.stringify({ webView: true, webViewDelayTime: 2500, webJs: script });
  const d = new SourceDebugger({
    bookSourceName: 'Test', bookSourceUrl: root, bookSourceType: 0,
    header: JSON.stringify({ Referer: root }),
    searchUrl: '/search?q={{key}},{"webView":true,"webViewDelayTime":0}',
    ruleSearch: { bookList: '@css:li', name: 'a@text', bookUrl: 'a@href' },
    ruleBookInfo: { tocUrl: '@js:baseUrl' },
    ruleToc: { chapterList: '@css:li', chapterName: 'a@text', chapterUrl: 'a@href' },
    ruleContent: { content: '@css:p@text', webJs: 'document.documentElement.outerHTML' },
  });
  const result = { success: true, statusCode: 200, headers: {}, responseTime: 1,
    body: '<li><a href="/read/123/">Test</a></li><p>Chapter</p>' };
  try {
    browser.renderElectronWebView = async (o: WebViewOptions) => {
      calls.push(o);
      return { ...result, url: o.url };
    };
    http.httpRequest = async () => ({ ...result, finalUrl: detail });
    await d.debugSearch('test');
    const info = await d.debugBookInfo(root + '/redirect');
    assert.deepEqual(info.parsedItems, [{ tocUrl: detail }]);
    await d.debugToc(detail + ',' + config);
    await d.debugContent(detail + '1,{"webView":true,"webViewDelayTime":4000}');
    assert.deepEqual(calls.map(o => o.delayTime), [0, 2500, 4000]);
    assert.equal(calls[0].headers?.Referer, root);
    assert.equal(calls[1].javaScript, script);
    assert.equal(calls[2].javaScript, 'document.documentElement.outerHTML');
    browser.renderElectronWebView = async () => ({ success: false, error: 'webJs timeout' });
    assert.equal((await d.debugContent(detail + '1,' + config)).error, 'webJs timeout');
  } finally {
    browser.renderElectronWebView = original;
    http.httpRequest = request;
  }
});
