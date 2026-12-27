const { createServer } = require('node:http');
function createDemo() {
  return createServer(async (req, res) => {
    const { pathname, searchParams: q } = new URL(req.url, 'http://127.0.0.1');
    const id = Number(pathname.split('/').pop()) || 1;
    let body = '';
    for await (const chunk of req) body += chunk;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const send = (html) => res.end(html);
    if (pathname === '/books') {
      const page = Number(q.get('p')) || 1,
        mode = q.get('type');
      if (mode === 'redirect' && page >= 43) {
        res.writeHead(302, { Location: '/books?type=redirect&p=1' });
        res.end();
        return;
      }
      const n = Math.min(page, 42) * 2;
      const ids =
        mode === 'partial' ? (page === 1 ? [1, 2, 3] : [3, 4, 5]) : [n - 1, n];
      return send(
        '<title>第 ' +
          page +
          ' / 82 页</title><ul>' +
          ids
            .map(
              (i) =>
                '<li><a href="/book/' +
                i +
                '">远山来信 · ' +
                i +
                '</a><span>林青</span></li>',
            )
            .join('') +
          '</ul>',
      );
    }
    if (pathname.startsWith('/book/'))
      return send(
        '<h1 data-id="' +
          id +
          '">远山来信 · ' +
          id +
          '</h1><p>一封信的旅程。</p>',
      );
    if (pathname === '/toc') {
      const bid = Number(new URLSearchParams(body).get('bid')) || 1;
      return send(
        '<a href="/">导航</a><dl>' +
          ['甲', '乙', '丙']
            .map(
              (s, i) =>
                '<dd><a href="/chapter/' +
                (10 * bid + i + 1) +
                '">' +
                s +
                '</a></dd>',
            )
            .join('') +
          '</dl>',
      );
    }
    if (pathname.startsWith('/chapter/'))
      return send(
        q.has('part')
          ? '<article>山那边亮起了灯。</article><a href="/chapter/' +
              (id + 1) +
              '">下一章</a>'
          : '<article>雨停了。<br>信到了。</article><a href="?part=2">下一页</a>',
      );
    res.writeHead(404);
    res.end();
  });
}
if (require.main === module)
  createDemo().listen(18482, '127.0.0.1', () =>
    console.log('本地样本已启动，请导入 demo.json。Ctrl+C 停止。'),
  );
module.exports = createDemo;
