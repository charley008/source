import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { SourceDebugger } from '../src/main/debug/source-debugger';
import { accessIssue } from '../src/shared/accessIssue';
import { build } from '../src/main/debug/xiangse/network';

test('正文测试拦截下一章和不同地址的重复正文，并显示分页失败的状态码', async (t) => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    const path = req.url!;
    seen.push(path);
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    if (path === '/limited-2.html') {
      res.writeHead(429);
      res.end('请求过多');
    } else if (path === '/one.html') {
      res.end('<article>本章正文</article><a rel="next" href="chapter2.html" aria-label="下一章">继续</a>');
    } else if (path === '/generic.html') {
      res.end('<article>本章正文</article><a rel="next" href="chapter2.html">继续</a>');
    } else {
      const match = path.match(/^\/(repeat|limited)-(\d+)\.html$/)!;
      res.end('<article>本章正文</article><a rel="next" href="' + match[1] + '-' + (Number(match[2]) + 1) + '.html">下一页</a>');
    }
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as {port: number}).port;
  const app = new SourceDebugger({
    bookSourceUrl: origin,
    bookSourceName: '分页',
    ruleContent: { content: '@css:article@text', nextContentUrl: '@css:a[rel=next]@href' },
  });
  const chapter = origin + '/chapter2.html';
  assert.equal((await app.debugContent(origin + '/one.html')).success, true);
  assert.equal((await app.debugContent(origin + '/generic.html', false, [chapter + ',{"webView":true}'])).success, true);
  assert.match((await app.debugContent(origin + '/repeat-1.html')).error || '', /重复正文/);
  const limited = await app.debugContent(origin + '/limited-1.html');
  assert.equal(limited.success, false);
  assert.equal(limited.requestResult?.statusCode, 429);
  assert.deepEqual(seen, ['/one.html', '/generic.html', '/repeat-1.html', '/repeat-2.html', '/limited-1.html', '/limited-2.html']);
});

test('验证页与拒绝访问的分类不依赖响应头大小写', () => {
  for (const value of ['CN-JS', 'javascript'])
    assert.match(accessIssue(200, { 'X-Challenge': value }) || '', /脚本验证/);
  assert.match(accessIssue(200, { 'x-challenge': 'captcha' }) || '', /人工/);
  assert.match(accessIssue(403, { 'x-challenge': 'cn-js' }) || '', /拒绝/);
  assert.equal(accessIssue(200, { 'x-challenge': 'unknown' }), undefined);
});

test('香色 WebView 允许省略脚本，仍拒绝不支持的脚本', async () => {
  const t = {
    source: {},
    query: { url: 'https://example.org/' },
    filters: {},
    page: 1,
    action: 'chapterContent',
  } as any;
  for (const webViewJs of [
    undefined,
    '',
    'document.documentElement.outerHTML',
  ]) {
    const r = await build(t, { webView: true, webViewJs }, {});
    assert.equal(r?.view, true);
  }
  await assert.rejects(
    build(t, { webView: true, webViewJs: 'document.title' }, {}),
    /未支持/,
  );
});

test('阅读：路径、重定向、短正文、会话及验证页', async (t) => {
  const seen: Array<[string, string]> = [];
  const server = createServer((req, res) => {
    const path = req.url!;
    seen.push([path, req.headers.cookie || '']);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (path === '/start') {
      res.writeHead(302, {
        location: '/book/toc',
        'set-cookie': 'start=1; Path=/book/',
      });
      res.end();
      return;
    }
    if (path === '/book/toc') {
      res.setHeader('Set-Cookie', [
        'demo=2; Path=/book/; HttpOnly',
        'start=; Max-Age=0; Path=/book/',
      ]);
      res.end('<li><a href="p1.html">第一章</a></li>');
      return;
    }
    if (path === '/challenge') {
      res.setHeader('X-Challenge', 'cn-js');
      res.end('<title>Loading...</title>');
      return;
    }
    res.end('<article>短正文</article>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin =
    'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const source = {
    bookSourceUrl: origin,
    bookSourceType: 0,
    bookSourceName: '实例',
    enabledCookieJar: true,
    ruleToc: {
      chapterList: '@css:li',
      chapterName: '@css:a@text',
      chapterUrl: '@css:a@href',
    },
    ruleContent: {
      content: '@css:article@text',
      nextContentUrl: '@css:a@href',
    },
    ruleBookInfo: { name: '@css:h1@text' },
  };
  const make = (key = 'a', enabled = true) =>
    new SourceDebugger({
      ...source,
      enabledCookieJar: enabled,
      __debugSession: key,
    });
  const info = await make().debugBookInfo(origin + '/challenge');
  assert.equal(info.success, false);
  assert.match(info.requestResult?.body || '', /Loading/);
  const toc = await make().debugToc(origin + '/start');
  assert.equal((toc.parsedItems as any)[0].url, origin + '/book/p1.html');
  const result = await make().debugContent(origin + '/book/p1.html');
  assert.equal(String(result.parsedItems).trim(), '短正文');
  assert.equal(result.success, true);
  await make('b').debugContent(origin + '/book/b');
  await make('a', false).debugContent(origin + '/book/off');
  await make().debugContent(origin + '/outside');
  assert.deepEqual(seen, [
    ['/challenge', ''],
    ['/start', ''],
    ['/book/toc', 'start=1'],
    ['/book/p1.html', 'demo=2'],
    ['/book/b', ''],
    ['/book/off', ''],
    ['/outside', ''],
  ]);
});
test('详情兼作目录，目录翻页，正文四页后遇下一章停止', async (t) => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    const path = req.url!;
    seen.push(path);
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    const page = Number(path.match(/-(\d+)/)?.[1] || 1);
    const toc = path.endsWith('/') || path.includes('list');
    const next = toc ? 'list-2.html' : '3085-' + (page + 1) + '.html';
    const more = page < (toc ? 2 : 4);
    res.end(
      (toc
        ? '<h1>测试</h1><div id="list"><ul><li><a href="' +
          (3084 + page) +
          '.html">章节' +
          page +
          '</a></li></ul></div>'
        : '<div class="con"><p>正文' + page + '</p></div>') +
        '<a href="prev.html">上一页</a><a href="' +
        (more ? next : '3086.html') +
        '">' +
        (more ? '下一页' : '下一章') +
        '</a>',
    );
  });
  server.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as any).port;
  const app = new SourceDebugger({
    bookSourceUrl: origin,
    bookSourceName: '分页',
    ruleBookInfo: { name: 'h1@text', tocUrl: '' },
    ruleToc: {
      chapterList: '#list@ul@li@a',
      chapterName: 'text',
      chapterUrl: 'href',
      nextTocUrl: 'text.下一页@href',
    },
    ruleContent: {
      content: 'class.con@p@html',
      nextContentUrl: 'text.下一页@href',
    },
  } as any);
  const url = origin + '/53/';
  const book = await app.debugBookInfo(url);
  assert.equal((book.parsedItems as any)[0].tocUrl, url);
  const toc = await app.debugToc(url);
  assert.deepEqual(
    (toc.parsedItems as any[]).map((c) => c.url),
    [url + '3085.html', url + '3086.html'],
  );
  const result = await app.debugContent(url + '3085.html');
  assert.equal(result.success, true, result.error);
  assert.deepEqual(String(result.parsedItems).match(/正文\d/g), [
    '正文1',
    '正文2',
    '正文3',
    '正文4',
  ]);
  assert.equal(seen.length, 7);
});
