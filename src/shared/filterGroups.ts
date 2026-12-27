import { Dict, object } from './xiangse';
export type FilterGroup = Dict & {
  key: string;
  items: (Dict & { title: string; value: any })[];
};
export type Shape = '单组对象' | '分组对象' | '分组数组' | '多行文本';
export function unpack(value: any): { shape: Shape; groups: FilterGroup[] } {
  if (value == null || value === '') return { shape: '单组对象', groups: [] };
  if (Array.isArray(value)) {
    if (
      !value.every(
        (g) =>
          object(g) &&
          typeof g.key === 'string' &&
          Array.isArray(g.items) &&
          g.items.every(
            (i: any) =>
              object(i) &&
              typeof i.title === 'string' &&
              Object.hasOwn(i, 'value'),
          ),
      )
    )
      throw Error('分组数组需要 key 和 items，每个选项需要 title、value');
    return { shape: '分组数组', groups: value };
  }
  if (typeof value === 'string') {
    const [key, ...lines] = value.split(/\r?\n/);
    return {
      shape: '多行文本',
      groups: [
        {
          key,
          items: lines
            .filter((x) => x.trim())
            .map((line) => {
              const i = line.indexOf('::');
              if (i < 0) throw Error('缺少双冒号分隔符：' + line);
              return { title: line.slice(0, i), value: line.slice(i + 2) };
            }),
        },
      ],
    };
  }
  if (!object(value)) throw Error('请填写筛选对象、数组或多行文本');
  const nested = Object.values(value).some(object);
  const groups = Object.entries(nested ? value : { filter: value }).map(
    ([key, opts]) => {
      if (!object(opts)) throw Error('不能混用单组和分组对象');
      return {
        key,
        items: Object.entries(opts).map(([title, value]) => ({ title, value })),
      };
    },
  );
  return { shape: nested ? '分组对象' : '单组对象', groups };
}
export function outputShape(shape: Shape, groups: FilterGroup[]): Shape {
  if (shape === '多行文本' && groups.length > 1) return '分组数组';
  if (
    shape === '单组对象' &&
    (groups.length > 1 || groups[0]?.key !== 'filter')
  )
    return '分组对象';
  return shape;
}
export function pack(shape: Shape, groups: FilterGroup[], original?: unknown) {
  const form = outputShape(shape, groups);
  const unique = (names: string[], label: string) => {
    if (names.some((s) => !s.trim() || s !== s.trim()))
      throw Error(label + '不能为空或包含首尾空格');
    if (new Set(names).size !== names.length) throw Error(label + '不能重复');
  };
  if (!groups.length) throw Error('请添加筛选组，或使用清空筛选');
  unique(
    groups.map((g) => g.key),
    '分组键',
  );
  for (const g of groups) {
    if (!g.items.length) throw Error(g.key + ' 至少需要一个选项');
    unique(
      g.items.map((i) => i.title),
      '选项名称',
    );
    if (
      form === '多行文本' &&
      (/[\r\n]/.test(g.key) ||
        g.items.some(
          (i) => /::|[\r\n]/.test(i.title) || /[\r\n]/.test(i.value),
        ))
    )
      throw Error('多行文本的名称不能含双冒号，字段内不能换行');
  }
  if (form === '分组数组') return groups;
  const first = groups[0];
  if (form === '多行文本')
    return [
      first.key,
      ...first.items.map((i) => i.title + '::' + i.value),
    ].join(
      typeof original === 'string' && original.includes('\r\n') ? '\r\n' : '\n',
    );
  const map = (g: FilterGroup) =>
    Object.fromEntries(g.items.map((i) => [i.title, i.value]));
  return form === '单组对象'
    ? map(first)
    : Object.fromEntries(groups.map((g) => [g.key, map(g)]));
}
