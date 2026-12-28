import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  generatedSource,
  pageQuestion,
  template,
  testSummary,
  xiangsePrompt,
} from '../src/shared/xiangseAI';
import { documentOf, Page } from '../src/shared/xiangse';

test('香色助手使用编辑器原生模板，只接受单别名书源', () => {
  const source = { 示例: template };
  const json = JSON.stringify(source);
  assert.ok(xiangsePrompt.includes(json));
  assert.deepEqual(generatedSource(json), source);
  const data = generatedSource('生成结果\n```json\n' + json + '\n```');
  assert.deepEqual(documentOf(data!, () => 'id').ids, { 示例: 'id' });
  for (const bad of [
    '{',
    '{}',
    '{"ruleSearch":{}}',
    JSON.stringify(template),
    JSON.stringify({ a: template, b: template }),
  ]) {
    assert.equal(generatedSource(bad), undefined);
  }
});

test('香色摘要保留命中统计，排除请求头、正文和字段值', () => {
  const page = {
    number: 1,
    request: { method: 'GET', status: 403, headers: { cookie: 'PRIVATE' } },
    rows: [],
    duplicates: [],
    raw: 'PRIVATE',
    traces: [{ key: 'title', count: 0, value: 'PRIVATE' }],
  } as unknown as Page;
  const summary = testSummary(
    ['chapterList'],
    { httpHeaders: 'PRIVATE', moreKeys: '{"list":"//li"}' },
    page,
  );
  assert.match(summary, /403/);
  assert.ok(summary.includes('//li') && summary.includes('title'));
  assert.ok(!summary.includes('PRIVATE'));
  assert.equal(testSummary(['chapterList']), '');
});

test('网页分析传入限长样本，无网页时保留原问题', () => {
  assert.equal(pageQuestion('问题'), '问题');
  const text = pageQuestion('问题', {
    url: 'https://example.org/?token=PRIVATE',
    sections: [{ name: '目录', html: '<li>' + 'x'.repeat(20000) }],
  });
  assert.ok(
    text.includes('<li>') && !text.includes('PRIVATE') && text.length < 9100,
  );
});
