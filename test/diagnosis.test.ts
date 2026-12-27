import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SourceDebugger } from '../src/main/debug/source-debugger';
import { diagnose } from '../src/renderer/lib/diagnosis';

async function search(bookList: string, name = '@css:a@text') {
  const source = {
    bookSourceUrl: 'https://example.org',
    searchUrl: 'data:text/plain,' + encodeURIComponent('<li><a>甲</a></li>'),
    ruleSearch: { bookList, name },
  };
  const result = await new SourceDebugger(
    source as ConstructorParameters<typeof SourceDebugger>[0]
  ).debugSearch('甲');
  const issues = result.logs.flatMap(log => log.issue ? [log.issue] : []);
  return diagnose('search', '', result.parsedItems, issues);
}

test('请求有结果时显示正常', async () => {
  assert.equal((await search('@css:li')).level, 'success');
});
test('加载占位页提示可能需要渲染，普通空页不误报', () => {
  assert.match(diagnose('content', '<title>Loading...</title>', '', []).message, /JavaScript/);
  assert.doesNotMatch(diagnose('content', '<script></script>', '', []).message, /JavaScript/);
});
test('缺失字段显示字段名，空详情不会显示成功', async () => {
  assert.match((await search('@css:li', '@css:h1@text')).message, /未匹配到 name/);
  assert.equal(diagnose('detail', '', [{}], []).level, 'warning');
});
test('异常选择器和正则显示语法错误', async () => {
  for (const rule of ['@css:ul[', ':(']) {
    assert.match((await search(rule)).message, /语法错误.*bookList/);
  }
  assert.match((await search('@css:li', '@css:a@text##(##')).message, /语法错误.*name/);
});
test('未知伪类和未实现的列表语法给出支持提示', async () => {
  for (const rule of ['@css:li:unknownExample', '@js:result']) {
    assert.match((await search(rule)).message, /尚未支持/);
  }
});
test('未识别异常保留字段名和原因', () => {
  const issue = { field: 'bookList', error: 'TypeError: unexpected result type' };
  assert.match(diagnose('search', '', [], [issue]).message, /内部解析异常.*bookList.*TypeError/);
});

test('拒绝页面优先于 Loading 和规则错误提示', () => {
  const result = diagnose('content', '<title>Loading...</title><body>Access denied.</body>', [], []);
  assert.equal(result.level, 'warning');
  assert.match(result.message, /拒绝访问/);
});
