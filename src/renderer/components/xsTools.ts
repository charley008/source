import { applyEdits, format, createScanner, SyntaxKind } from 'jsonc-parser';
import {
  Dict,
  actions,
  categories,
  object,
  options,
  parseDraft,
  pretty,
} from '../../shared/xiangse';
import { unpack, pack } from '../../shared/filterGroups';

export function jsonLayout(code: string, compact = false) {
  parseDraft(code);
  if (!compact)
    return applyEdits(
      code,
      format(code, undefined, { insertSpaces: true, tabSize: 2, eol: '\n' }),
    ).trim();
  const scanner = createScanner(code, true);
  let out = '';
  while (scanner.scan() !== SyntaxKind.EOF)
    out += code.slice(
      scanner.getTokenOffset(),
      scanner.getTokenOffset() + scanner.getTokenLength(),
    );
  return out;
}
const needed: Record<string, string[]> = {
  searchBook: ['requestInfo', 'list', 'bookName', 'detailUrl'],
  bookWorld: ['requestInfo', 'list', 'bookName', 'detailUrl'],
  bookDetail: ['bookName'],
  chapterList: ['list', 'title', 'url'],
  chapterContent: ['content'],
};
export type Issue = {
  path: string[];
  message: string;
  before?: unknown;
  after?: unknown;
};
export function inspectSource(source: Dict, repair = false) {
  const issues: Issue[] = [];
  function check(
    o: Dict,
    key: string,
    path: string[],
    message: string,
    after?: unknown,
  ) {
    issues.push({ path: [...path, key], message, before: o[key], after });
    if (repair && after !== undefined) o[key] = after;
  }
  for (const k of ['sourceName', 'sourceUrl', 'sourceType'])
    if (!source[k]) check(source, k, [], '缺少基本信息');
  if (typeof source.weight !== 'string')
    check(
      source,
      'weight',
      [],
      '权重应为字符串',
      typeof source.weight === 'number' ? String(source.weight) : undefined,
    );
  if (![0, 1].includes(source.enable))
    check(
      source,
      'enable',
      [],
      '启用状态应为数字 0 或 1',
      ['0', '1', true, false].includes(source.enable)
        ? Number(source.enable)
        : undefined,
    );
  for (const action of Object.keys(actions)) {
    const mod = source[action];
    if (mod === undefined) continue;
    if (!object(mod)) {
      check(source, action, [], '动作应为对象');
      continue;
    }
    const paths = action === 'bookWorld' ? categories(mod) : [[]];
    if (!paths.length) check(source, action, [], '未找到分类规则');
    for (const parts of paths) {
      const r = parts.reduce((v, k) => v[k], mod),
        path = [action, ...parts];
      if (r.actionID !== action)
        check(r, 'actionID', path, '动作标识应与模块一致', action);
      if (!Object.hasOwn(r, 'validConfig'))
        check(r, 'validConfig', path, '缺少校验字段', '');
      for (const k of needed[action])
        if (!String(r[k] ?? '').trim())
          check(r, k, path, '缺少常规规则，请核对是否由脚本提供');
      try {
        const c = options(r),
          { groups, shape } = unpack(c.requestFilters);
        if (groups.length) pack(shape, groups);
        const script = String(c.requestInfo || '');
        const keys = new Set<string>();
        for (const m of script.matchAll(
          /params\.filters\.([\w$]+)|%@filters\.([\w$]+)/g,
        ))
          keys.add(m[1] || m[2]);
        for (const m of script.matchAll(/\{([^{}]+)\}\s*=\s*params\.filters/g))
          for (const part of m[1].split(','))
            keys.add(part.trim().split(/[:=\s]/)[0]);
        for (const k of keys)
          if (k && !groups.some((g) => g.key === k))
            check(r, 'requestInfo', path, '未定义筛选组 ' + k);
        if (/%@filter\b/.test(script) && !groups.length)
          check(r, 'requestInfo', path, '引用了 %@filter 但没有配置筛选项');
      } catch (e) {
        check(r, 'moreKeys', path, String(e));
      }
    }
  }
  return issues;
}
export async function formatScripts(source: Dict) {
  const prettier = await import('prettier/standalone');
  const babel = await import('prettier/plugins/babel');
  const estree = await import('prettier/plugins/estree');
  const issues: Issue[] = [];
  async function visit(obj: Dict, path: string[]) {
    for (const [key, v] of Object.entries(obj)) {
      if (v && typeof v === 'object') {
        await visit(v, [...path, key]);
        continue;
      }
      if (typeof v !== 'string') continue;
      const m = /(?:^\s*|\|\|\s*)@js:/i.exec(v);
      if (!m) continue;
      const start = m.index + m[0].length;
      try {
        const after =
          v.slice(0, start) +
          '\n' +
          (
            await prettier.format(v.slice(start), {
              parser: 'babel',
              plugins: [babel, (estree as any).default ?? estree],
              singleQuote: true,
              printWidth: 80,
            })
          ).trim();
        if (after !== v) {
          issues.push({
            path: [...path, key],
            message: '整理 JS',
            before: v,
            after,
          });
          obj[key] = after;
        }
      } catch (e) {
        issues.push({
          path: [...path, key],
          message: '跳过无法解析的 JS · ' + String(e),
        });
      }
    }
  }
  for (const k of Object.keys(actions))
    if (object(source[k])) await visit(source[k], [k]);
  return issues;
}
