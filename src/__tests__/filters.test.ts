import { filterBinding, options, writeFilters } from '../shared/xiangse';
test('筛选条件写回原位置并保留其他选项', () => {
  for (const value of [
    'cat\n全部::1',
    [{ key: 'cat', items: [{ title: '全部', value: 1 }] }],
    { cat: { 全部: 1 } },
  ]) {
    const direct = { requestFilters: value, moreKeys: { pageSize: 20 } };
    writeFilters(direct, 'abc');
    expect(direct).toEqual({
      requestFilters: 'abc',
      moreKeys: { pageSize: 20 },
    });
    for (const encoded of [true, false]) {
      const more = { pageSize: 20, requestFilters: value };
      const rule = {
        requestFilters: 'old',
        moreKeys: encoded ? JSON.stringify(more) : more,
      };
      expect(filterBinding(rule)).toEqual({
        value,
        nested: true,
        shadowed: true,
      });
      writeFilters(rule, 'next');
      expect(options(rule).requestFilters).toBe('next');
      expect(rule.requestFilters).toBe('old');
      expect(typeof rule.moreKeys).toBe(encoded ? 'string' : 'object');
      expect(options(rule).pageSize).toBe(20);
    }
  }
  const blank = {};
  writeFilters(blank, 'key');
  expect(blank).toEqual({ moreKeys: { requestFilters: 'key' } });
  expect(() => filterBinding({ moreKeys: '{' })).toThrow();
});
import { pack, unpack } from '../shared/filterGroups';
test('第12章 单组、多组、文本和数组往返', () => {
  for (const value of [
    { 玄幻: '1', 都市: '3' },
    { _alias: { 玄幻: '1' }, _sort: { 最新: 0 } },
    'cat\n总榜::/hot/\n日榜::/hot/day/',
    [{ key: 'type', extra: 3, items: [{ title: '都市', value: '03', id: 1 }] }],
  ]) {
    const { shape, groups } = unpack(value);
    expect(pack(shape, groups)).toEqual(value);
  }
  const { shape, groups } = unpack({ 玄幻: '1' });
  expect(groups[0].key).toEqual('filter');
  groups.push({ key: '_sort', items: [{ title: '最新', value: '01' }] });
  expect(pack(shape, groups)).toEqual({
    filter: { 玄幻: '1' },
    _sort: { 最新: '01' },
  });
  expect(() => pack(shape, [groups[0], groups[0]])).toThrow('重复');
});
