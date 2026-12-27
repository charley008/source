import * as cheerio from 'cheerio';
import { DOMParser } from '@xmldom/xmldom';
import xpath from 'xpath';
import { JSONPath } from 'jsonpath-plus';
import { Dict, Page, Task, Trace, object } from '../../../shared/xiangse';
import { script } from './script';
import { absolute } from './network';

export function jsonValue(path: string, node: any): any {
  if (path.startsWith('$'))
    return JSONPath({ path, json: node, eval: false, wrap: false });
  for (const alt of path.split('|')) {
    let v = node;
    for (const part of alt.trim().split('/').filter(Boolean)) {
      const [key, ...indexes] = part.split('[');
      const read = (item: any) =>
        item != null && Object.hasOwn(item, key) ? item[key] : undefined;
      if (key)
        v = Array.isArray(v) ? v.map(read).filter((x) => x != null) : read(v);
      for (const i of indexes) {
        const n = parseInt(i, 10);
        v = Array.isArray(v) ? (v.at(n > 0 ? n - 1 : n) ?? v[0]) : undefined;
      }
    }
    if (v != null && v !== '') return v;
  }
}
function content(n: any): string {
  if (n.nodeType !== 1) return n.nodeValue || '';
  if (['script', 'style'].includes(n.nodeName)) return '';
  let s = '';
  for (let child = n.firstChild; child; child = child.nextSibling)
    s += content(child);
  return s + (/^(br|p|div|li|section)$/.test(n.nodeName) ? '\n' : '');
}
const meta = new Set(
  'actionID success JSParser jsParser host parserID responseFormatType requestInfo requestFilters moreKeys validConfig removeHtmlKeys list nextPageUrl httpParams httpHeaders POST method pageSize maxPage requestParamsEncode responseEncode responseEncoding encoding webViewJs webViewJsDelay webView cacheTime'.split(
    ' ',
  ),
);
const empty = (v: any) =>
  v == null || v === '' || (Array.isArray(v) && v.length === 0);
const array = (v: any) => (empty(v) ? [] : Array.isArray(v) ? v : [v]);

export async function parse(
  t: Task,
  rule: Dict,
  config: Dict,
  params: Dict,
  p: Page,
) {
  const json =
    /json/i.test(rule.responseFormatType || rule.parserID) ||
    /^\s*[\[{]/.test(p.raw);
  const root = json
    ? JSON.parse(p.raw)
    : new DOMParser({ errorHandler: () => {} }).parseFromString(
        cheerio.load(p.raw).xml(),
        'application/xml',
      );
  const path = [t.alias, t.action, ...t.path].join('.');
  async function field(key: string, node: any, index = 0) {
    const ruleText = String(rule[key] ?? '').trim();
    const trace: Trace = {
      key,
      index,
      rule: ruleText,
      method: '',
      count: 0,
      node: '',
      before: '',
      value: '',
    };
    p.traces.push(trace);
    const list = key === 'list';
    let value: any;
    try {
      const [head, ...js] = ruleText.split(/\s*\|\|\s*@js:/);
      const direct = head.startsWith('@js:');
      if (!direct) {
        for (const part of head.split(/\s*\|\|\s*/)) {
          if (part.includes('@replace:')) {
            if (!empty(value))
              value = await script(
                'return String(result).replace(new RegExp(config.pattern,"g"),config.replacement)',
                {
                  pattern: part.split('@replace:')[1],
                  replacement: part.split('@replace:')[0],
                },
                {},
                value,
              );
            continue;
          }
          if (!empty(value)) continue;
          const expr = part.replace(/^@path:/, '').trim();
          if (!expr) continue;
          let hits: any[];
          if (json || !node?.nodeType) {
            trace.method = expr.startsWith('$') ? 'JSONPath' : '香色路径';
            hits = array(jsonValue(expr, node));
          } else {
            const scoped =
              node !== root && expr.startsWith('/') ? '.' + expr : expr;
            trace.method = 'XPath ' + scoped;
            hits = array(xpath.select(scoped, node));
          }
          trace.count = hits.length;
          trace.node = String(
            json ? JSON.stringify(hits[0] ?? '') : (hits[0] ?? ''),
          ).slice(0, 240);
          if (list) value = hits;
          else if (json || !node?.nodeType)
            value =
              hits.length === 1 ? hits[0] : hits.length ? hits : undefined;
          else
            value = hits
              .map((n) =>
                typeof n === 'object'
                  ? key === 'content'
                    ? content(n)
                    : n.textContent
                  : String(n),
              )
              .join('\n')
              .trim();
          trace.before = list ? hits.length : value;
        }
      }
      if (direct || js.length) {
        const arg = direct
          ? node === root
            ? p.raw
            : json
              ? node
              : String(node)
          : empty(value)
            ? undefined
            : value;
        trace.method += direct ? 'JS · 当前节点' : ' → JS';
        value = await script(
          direct ? ruleText.slice(4) : js.join('||@js:'),
          config,
          params,
          arg,
        );
        if (direct) trace.count = array(value).length;
      }
      if (key === 'nextPageUrl') {
        p.nextRaw = String(trace.before || value || '');
        if (!json && value && trace.node) {
          const link = String(value);
          const anchors = xpath.select('//a[@href]', root) as any[];
          if (
            anchors.some(
              (a) =>
                (a.getAttribute('href') === link ||
                  a.getAttribute('href') === trace.before) &&
                /下一章|下章/.test(a.textContent),
            )
          ) {
            trace.warning = '下一章链接，停止章内翻页';
            value = '';
          }
        }
      }
      if (
        value &&
        typeof value === 'string' &&
        /^(url|detailUrl|chapterListUrl|tocUrl|nextPageUrl|cover)$/i.test(key)
      )
        value = value.startsWith('#')
          ? value
          : absolute(value.trim(), params.responseUrl);
      trace.value = list ? array(value).length : (value ?? '');
      if (empty(value) && key !== 'nextPageUrl')
        trace.warning = path + '.' + key + ' 第 ' + (index + 1) + ' 条未取到值';
      return list ? array(value) : (value ?? '');
    } catch (e: any) {
      trace.warning =
        path +
        '.' +
        key +
        ' 第 ' +
        (index + 1) +
        ' 条 ' +
        trace.method +
        ' · ' +
        e.message;
      throw Error(trace.warning);
    }
  }
  const multiple = ['searchBook', 'bookWorld', 'chapterList'].includes(
    t.action,
  );
  if (multiple && !rule.list) throw Error(path + '.list 缺少列表规则');
  if (t.action === 'chapterContent' && !rule.content)
    throw Error(path + '.content 缺少正文规则');
  const nodes = multiple ? await field('list', root) : [root];
  const keys = Object.keys(rule).filter(
    (k) =>
      !meta.has(k) &&
      !k.startsWith('_') &&
      typeof rule[k] === 'string' &&
      rule[k],
  );
  if (nodes.length > 10000) throw Error('列表超过 10000 条保护上限');
  for (let i = 0; i < nodes.length; i++) {
    const row: Dict = Object.create(null);
    for (const k of keys) row[k] = await field(k, nodes[i], i);
    if (multiple || Object.values(row).some((v) => !empty(v))) p.rows.push(row);
  }
  if (rule.nextPageUrl) p.next = await field('nextPageUrl', root);
  if (String(p.next).startsWith('#') || (rule.nextPageUrl && !p.next))
    p.reason = '正常末页';
  else if (config.maxPage && t.page >= Number(config.maxPage))
    p.reason = '规则上限';
  else if (
    ['searchBook', 'bookWorld'].includes(t.action) &&
    nodes.length < Number(config.pageSize)
  )
    p.reason = '不足 pageSize';
  else if (!p.rows.length) p.reason = '合法空结果';
  else if (!p.next && ['bookDetail', 'chapterContent'].includes(t.action))
    p.reason = '正常末页';
}
