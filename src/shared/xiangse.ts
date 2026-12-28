export type Dict = Record<string, any>;
export const actions = {
  searchBook: '搜索',
  bookWorld: '发现',
  bookDetail: '详情',
  chapterList: '目录',
  chapterContent: '正文',
};
export type Action = keyof typeof actions;
export const pretty = (x: unknown) => JSON.stringify(x, null, 2);
export const object = (v: any): v is Dict =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function isSource(v: any) {
  return (
    object(v) &&
    Object.keys(actions).some(
      (k) =>
        object(v[k]) &&
        (v.sourceUrl ||
          v[k].actionID === k ||
          v[k].list ||
          v[k].requestInfo ||
          v[k].content ||
          (k === 'bookWorld' && Object.values(v[k]).some(object))),
    )
  );
}
export function isPackage(v: any) {
  return object(v) && Object.values(v).some(isSource);
}
export function parseDraft(text: string) {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e: any) {
    const pos = Number(/position (\d+)/.exec(e.message)?.[1] ?? text.length);
    const lines = text.slice(0, pos).split('\n');
    throw Object.assign(
      new Error(
        'JSON 第 ' +
          lines.length +
          ' 行，第 ' +
          (lines.at(-1)!.length + 1) +
          ' 列 · ' +
          e.message,
      ),
      { pos },
    );
  }
}
export type XSOrigin = {path: string; alias: string | null};
export type Doc = { files?: Record<string, XSOrigin | null>; id: string; data: Dict; ids: Record<string, string> };
export function documentOf(
  data: Dict,
  id = () => crypto.randomUUID() as string,
): Doc {
  if (!isPackage(data))
    throw Error('未识别香色格式，需要外层别名及至少一项动作配置');
  return {
    id: id(),
    data,
    ids: Object.fromEntries(
      Object.keys(data)
        .filter((k) => isSource(data[k]))
        .map((k) => [k, id()]),
    ),
  };
}
export function edited(doc: Doc, key: string, text: string) {
  const data = parseDraft(text);
  if (!object(data) || Object.keys(data).length !== 1)
    throw Error('编辑区只放一个别名及其配置');
  const alias = Object.keys(data)[0];
  if (!alias.trim() || !isSource(data[alias]))
    throw Error('别名为空或缺少动作配置');
  if (key !== alias && Object.hasOwn(doc.data, alias))
    throw Error('同包别名重复');
  function update(map: Dict, value: any) {
    return Object.fromEntries(
      Object.entries(map).map(([k, v]) =>
        k === key ? [alias, value] : [k, v],
      ),
    );
  }
  return {
    ...doc,
    data: update(doc.data, data[alias]),
    ids: update(doc.ids, doc.ids[key]),
  };
}
export function moreOptions(rule: Dict): Dict {
  const more =
    typeof rule.moreKeys === 'string' && rule.moreKeys.trim()
      ? parseDraft(rule.moreKeys)
      : rule.moreKeys;
  if (more == null || (typeof more === 'string' && !more.trim())) return {};
  if (!object(more)) throw Error('moreKeys 需要 JSON 对象');
  return more;
}
export function options(rule: Dict) {
  return { ...rule, ...moreOptions(rule) };
}

export function filterBinding(rule: Dict) {
  const more = moreOptions(rule);
  const nested =
    Object.hasOwn(more, 'requestFilters') ||
    !Object.hasOwn(rule, 'requestFilters');
  const value = (nested ? more : rule).requestFilters;
  return {
    value,
    nested,
    shadowed: nested && Object.hasOwn(rule, 'requestFilters'),
  };
}
export function writeFilters(rule: Dict, value: unknown) {
  const binding = filterBinding(rule);
  if (!binding.nested) {
    rule.requestFilters = value;
    return;
  }
  const more = { ...moreOptions(rule), requestFilters: value };
  rule.moreKeys =
    typeof rule.moreKeys === 'string' ? JSON.stringify(more) : more;
}
export function categories(world: Dict = {}, path: string[] = []): string[][] {
  if (!object(world)) return [];
  if (world.list || world.requestInfo || (world.parserID && world.actionID))
    return [path];
  return Object.entries(world).flatMap(([name, value]) =>
    categories(value, [...path, name]),
  );
}
export type Task = {
  id: string;
  alias: string;
  source: Dict;
  action: Action;
  path: string[];
  query: Dict;
  filters: Dict;
  keyword: string;
  page: number;
  next?: string;
  replay: boolean;
  revision: number;
};
export type Trace = {
  key: string;
  index: number;
  rule: string;
  method: string;
  count: number;
  node: string;
  before: any;
  value: any;
  warning?: string;
};
export type Page = {
  number: number;
  request: Dict;
  raw: string;
  traces: Trace[];
  rows: Dict[];
  next: string;
  nextRaw: string;
  reason: string;
  ms: number;
  error?: string;
  ids: string[];
  duplicates: number[];
  repeat?: number;
  loop?: number;
  warning?: string;
};
export const sensitive =
  /pass(word)?|auth(?!or(?!ization))|token|cookie|session|secret|sign|api.?key|credential|access.?key|^key$|^sid$/i;
export function redact(s: string) {
  return s
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1***@')
    .replace(/([?&]|^)([^=&\s]+)=([^&#\s]*)/g, (all, p, k) => {
      try {
        return sensitive.test(decodeURIComponent(k)) ? p + k + '=***' : all;
      } catch {
        return p + k + '=***';
      }
    });
}
export function report(pages: Page[]) {
  return pages.map(
    ({
      number,
      request,
      rows,
      duplicates,
      reason,
      repeat,
      loop,
      ms,
      traces,
      error,
    }) => ({
      number,
      action: request.action,
      revision: request.revision,
      method: request.method,
      status: request.status,
      encoding: request.encoding,
      count: rows.length,
      added: duplicates.filter((n) => !n).length,
      responseDigest: request.digest,
      responseLength: request.length,
      replay: request.replay,
      pageIndex: request.pageIndex,
      duplicates,
      reason,
      repeat,
      loop,
      ms,
      failed: !!error,
      stage: error?.split(' · ')[0].split('.').at(-1),
      redirectStatus: request.redirects?.map((r: Dict) => r.status),
      warnings: traces.filter((t) => t.warning).length,
      fields: traces.map(({ index, key, count, warning }) => ({
        index,
        key,
        count,
        warning: !!warning,
      })),
    }),
  );
}

// Only the five main actions use the mobile editor's empty validation slot.
export function withValidConfig(source: Dict) {
  const result = { ...source };
  const complete = (v: Dict) =>
    Object.hasOwn(v, 'validConfig') ? v : { ...v, validConfig: '' };
  function world(v: Dict): Dict {
    if (v.actionID === 'bookWorld' || v.requestInfo || v.list || v.parserID)
      return complete(v);
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, object(x) ? world(x) : x]),
    );
  }
  for (const k of Object.keys(actions)) {
    if (object(source[k]) && Object.keys(source[k]).length)
      result[k] = k === 'bookWorld' ? world(source[k]) : complete(source[k]);
  }
  return result;
}
