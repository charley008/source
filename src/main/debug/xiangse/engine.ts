import {
  Task,
  Page,
  Dict,
  options,
  object,
  redact,
  sensitive,
} from '../../../shared/xiangse';
import { Network, build, hash, mergeHeaders } from './network';
import { parse } from './parser';

export class Engine {
  constructor(public net = new Network()) {}
  async page(t: Task, previous: Page[] = []) {
    const start = Date.now();
    const p: Page = {
      number: t.page,
      request: {
        alias: t.alias,
        action: t.action,
        revision: t.revision,
        pageIndex: t.page,
        replay: t.replay,
      },
      raw: '',
      traces: [],
      rows: [],
      next: '',
      nextRaw: '',
      reason: '',
      ms: 0,
      ids: [],
      duplicates: [],
    };
    let stage = '配置';
    try {
      const rule = t.path.reduce((a, k) => a?.[k], t.source[t.action]);
      if (!object(rule)) throw Error('缺少动作配置');
      const c: Dict = {
        host: t.source.sourceUrl,
        requestParamsEncode: t.source.requestParamsEncode,
        responseEncode: t.source.responseEncode,
        ...options(rule),
      };
      c.httpHeaders = mergeHeaders(t.source.httpHeaders, c.httpHeaders);
      if (
        c.parserID &&
        !/^(dom|json|jsonpath|xpath|webview)$/i.test(c.parserID)
      )
        throw Error('未支持解析器 ' + c.parserID);
      const params: Dict = {
        actionID: t.action,
        pageIndex: t.page,
        keyWord: t.keyword,
        queryInfo: t.query,
        filters: t.filters,
        filter: Object.values(t.filters)[0],
        lastResponse: previous.length
          ? { list: previous.at(-1)?.rows, nextPageUrl: t.next }
          : undefined,
      };
      stage = 'requestInfo';
      const req = await build(t, c, params);
      p.request.filters = Object.fromEntries(
        Object.entries(t.filters).map(([k, v]) => [
          k,
          sensitive.test(k) ? '***' : redact(String(v)),
        ]),
      );
      if (!req) {
        p.reason = '正常末页 #';
        return p;
      }
      Object.assign(p.request, req.summary, {
        transport: req.view ? 'WebView' : 'HTTP',
      });
      const loop = previous.find(
        (x) => x.request.fingerprint === req.summary.fingerprint,
      );
      if (loop) {
        p.loop = loop.number;
        p.reason = '请求循环 → 第 ' + loop.number + ' 页';
        return p;
      }
      stage = '网络';
      const res = await this.net.get(t, req);
      p.raw = res.raw;
      params.responseUrl = res.final;
      Object.assign(p.request, {
        final: redact(res.final),
        encoding: res.encoding,
        status: res.status,
        length: p.raw.length,
        digest: hash(p.raw).slice(0, 16),
      });
      p.request.title = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(p.raw)?.[1];
      if (/<body[^>]*>\s*Access denied\.?\s*<\/body>/i.test(p.raw))
        throw Error('站点拒绝访问 · Access denied (HTTP ' + res.status + ')');
      if (res.issue) throw Error(res.issue);
      if (res.status >= 400) throw Error('HTTP ' + res.status);
      // A verification script may replace the document before any book fields exist.
      if (
        /^Loading(?:\.{3}|…)?$/i.test(p.request.title?.trim() || '') &&
        /<script\b/i.test(p.raw) &&
        /navigator\.webdriver/i.test(p.raw) &&
        /Access denied/i.test(p.raw)
      ) {
        stage = '响应检查';
        throw Error('HTTP ' + res.status + ' · 网站返回了脚本验证页，未取得书源内容');
      }
      stage = '解析';
      await parse(t, rule, c, params, p);
      if (
        !p.rows.length &&
        /^(信息提示|資訊提示|错误提示|访问受限|安全验证|请求失败|Access Denied)$/i.test(
          p.request.title?.trim() || '',
        )
      ) {
        stage = '响应检查';
        const hint = /<(?:b|strong|h1)\b[^>]*>([^<]{1,200})</i.exec(p.raw)?.[1];
        throw Error(
          'HTTP ' +
            res.status +
            ' · ' +
            p.request.title +
            ' · ' +
            (hint?.trim() || '页面未命中，请检查原始响应'),
        );
      }
      if (!p.rows.length) p.reason = '合法空结果';
      diagnose(p, previous, t.action);
    } catch (e: any) {
      p.error =
        [t.alias, t.action, ...t.path, stage].join('.') +
        ' · ' +
        redact(
          [e.message || String(e), e.cause?.code, e.cause?.message]
            .filter(Boolean)
            .join(' · '),
        );
      p.reason = p.error.includes('未支持')
        ? '能力未支持'
        : p.error.includes('依赖缺失')
          ? '依赖上一步失败'
          : stage === '网络'
            ? t.replay
              ? '回放失败'
              : '网络失败'
            : '执行失败';
    } finally {
      p.ms = Date.now() - start;
    }
    return p;
  }
}
export function diagnose(p: Page, previous: Page[], action: string) {
  const seen = new Map<string, number>(),
    titles = new Set<string>();
  for (const page of previous) {
    page.ids.forEach((id) => {
      if (!seen.has(id)) seen.set(id, page.number);
    });
    page.rows.forEach((r) => titles.add(r.title || r.bookName));
  }
  p.ids = p.rows.map((row, i) => {
    const title = row.title || row.bookName;
    const key =
      action === 'chapterContent'
        ? hash(row.content ?? row)
        : [row.chapterId, row.id, row.bookId, row.detailUrl, row.url].find(
            (v) => v != null && v !== '',
          );
    const id = key != null ? String(key) : '无标识/' + p.number + '/' + i;
    if (title && titles.has(title) && !seen.has(id))
      p.warning = '同名条目，保留不同标识';
    titles.add(title);
    p.duplicates.push(seen.get(id) || 0);
    if (!seen.has(id)) seen.set(id, p.number);
    return id;
  });
  if (p.ids.length && p.duplicates.every(Boolean)) {
    p.repeat = previous.find(
      (x) => JSON.stringify(x.ids) === JSON.stringify(p.ids),
    )?.number;
    p.reason = p.repeat ? '整页重复 → 第 ' + p.repeat + ' 页' : '无新增';
  }
}
