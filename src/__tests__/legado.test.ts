/** @jest-environment node */
import { parseList, parseRule } from '../main/debug/rule-parser';

const ctx = {
  body: '<meta><ul><li><a>分类：玄鉴</a><li>B</ul>',
  baseUrl: 'https://example.org',
  variables: {},
};
test('XPath 兼容 HTML 空标签与省略闭合的列表', () => {
  expect(parseList(ctx, '//li')).toHaveLength(2);
  expect(parseList(ctx, '@xpath://li')[0].text()).toBe('分类：玄鉴');
});
test('CSS 与 XPath 正则可删除前缀或替换', () => {
  expect(parseRule(ctx, 'a@text##分类：').data).toBe('玄鉴');
  expect(parseRule(ctx, '//a/text()##分类：##').data).toBe('玄鉴');
  expect(parseRule(ctx, '//a/text()##分类##类型').data).toBe('类型：玄鉴');
});
test('JS 中的逻辑运算符不拆成规则', () => {
  expect(parseRule(ctx, 'a@text@js:result && result || 1').data).toBe('分类：玄鉴');
  expect(parseRule(ctx, '@js:0 || 7').data).toBe(7);
});
