import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFromElement, parseList, parseRule } from '../src/main/debug/rule-parser';

const baseUrl = 'https://ixdzs8.com';
const ctx = {
  baseUrl,
  variables: {},
  body: `<ul class="u-list">
    <li class="burl" data-url="/read/1/"><h3 class="bname"><a href="/read/1/">甲</a></h3></li>
    <li class="burl" data-url="/read/2/"><h3 class="bname"><a href="/read/2/">乙</a></h3></li>
    <li>广告</li>
  </ul>`,
};

for (const rule of [
  '@css:ul.u-list li.burl',
  '@CSS:ul.u-list > li[data-url]',
  'ul.u-list li.burl',
  'class.u-list.0@class.burl',
]) {
  test(rule, () => {
    const books = parseList(ctx, rule);
    assert.equal(books.length, 2);
    assert.equal(parseFromElement(books[1], 'h3.bname a@text', baseUrl).data, '乙');
  });
}

test('CSS 字段只取命中内容，缺失时允许备用规则生效', () => {
  assert.deepEqual(parseRule(ctx, '@css:h3.bname a@text').data, ['甲', '乙']);
  assert.equal(parseRule(ctx, '@css:.missing@text').matchCount, 0);
  assert.deepEqual(parseRule(ctx, '@css:.missing@text||@css:h3 a@text').data, ['甲', '乙']);
});

test('选择器属性值中的 @ 不会截断 CSS', () => {
  const page = { ...ctx, body: '<a title="a@b" href="/book">链接</a>' };
  const rule = '@css:a[title="a@b"]';
  assert.equal(parseList(page, rule).length, 1);
  assert.equal(parseRule(page, rule + '@href').data, baseUrl + '/book');
});

test('章节链接先替换相对路径，再补全 URL，保留 WebView 参数', () => {
  const page = { ...ctx, body: '<a href="/read/1/p2.html">章节</a>' };
  const options = ',{"webView":true,"webViewDelayTime":3000}';
  const rule = '@css:a@href##^(/read/[0-9]+/p[0-9]+[.]html)$##' + baseUrl + '$1' + options;
  assert.equal(parseRule(page, rule).data, baseUrl + '/read/1/p2.html' + options);
  const relativeRule = 'a@href##^(/read/.*)$##$1' + options;
  assert.equal(parseRule(page, relativeRule).data, baseUrl + '/read/1/p2.html' + options);
});

test('普通 src 的替换结果仍会补全，空结果保持为空', () => {
  const page = { ...ctx, body: '<img src="/small/a.jpg">' };
  assert.equal(parseRule(page, 'img@src##^/small/##/big/').data, baseUrl + '/big/a.jpg');
  assert.equal(parseRule(page, 'img@src##^/small/.*##').matchCount, 0);
});

test('修真堂原始 kind 规则支持相邻内嵌规则、内部 && 和末尾正则', () => {
  const rule = String.raw`{{@@.bread@a.1@text}}{{@@li[class="text-more"]@a.0@text&&.newlist-zj@textNodes}}##\(|\)`;
  const page = { ...ctx, body: `
    <ul class="bread"><li><a>首页</a></li><li><a>(玄幻魔法)</a></li><li><a>模拟书</a></li></ul>
    <ul><li class="text-more"><a>(都市言情)</a><div class="newlist-zj">(连载)</div></li>
    <li class="other"><a>无分类</a></li></ul>` };
  const [bread] = parseList(page, '@css:.bread');
  const [book] = parseList(page, '@css:li.text-more');
  const [other] = parseList(page, '@css:li.other');
  assert.equal(parseFromElement(bread, rule, baseUrl).data, '玄幻魔法');
  assert.equal(parseFromElement(book, rule, baseUrl).data, '都市言情\n连载');
  assert.deepEqual(parseFromElement(other, rule, baseUrl), { success: true, data: [], matchCount: 0 });
});

test('内嵌规则中的 || 和外层备用规则独立处理，输出不再按选择器执行', () => {
  const page = { ...ctx, body: '<p>甲 || 乙</p><span>备用值</span>' };
  assert.equal(parseRule(page, '{{@@.missing@text||p@text}}').data, '甲 || 乙');
  assert.equal(parseRule(page, '{{@@.missing@text}}||@css:span@text').data, '备用值');
  assert.equal(
    parseRule({ ...ctx, body: '<a href="/chapter">章节</a>' }, '{{@@a@href}},{"webView":true}').data,
    baseUrl + '/chapter,{"webView":true}',
  );
});

test('修真堂详情页的 Jsoup 属性正则支持备用字段名', () => {
  const page = { ...ctx, body: '<meta property="og:novel:author" content="作者"><meta property="og:novel:category" content="玄幻"><meta property="og:novel:status" content="连载"><meta property="og:novel:update_time" content="今天">' };
  assert.equal(parseRule(page, '[property~=author]@content').data, '作者');
  assert.deepEqual(parseRule(page, '[property~=category|status|update_time]@content').data, ['玄幻', '连载', '今天']);
  assert.equal(parseRule(page, '@css:meta[property~=author]@content').matchCount, 0);
});
