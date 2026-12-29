import { accessIssue } from '../../../shared/accessIssue';
import { ProxyAgent } from 'undici';
import { withPeer } from '../http-peer';
import { begin, fields } from '../traffic';
import { createHash } from 'node:crypto';
import iconv from 'iconv-lite';
import { CookieJar } from 'tough-cookie';
import { Dict, Task, object, redact, sensitive } from '../../../shared/xiangse';
import { script } from './script';

export function hash(v: unknown) {
  return createHash('sha256').update(JSON.stringify(v)).digest('hex');
}
export function absolute(link: string, base?: string) {
  if (!link || link === '#') return link;
  const url = new URL(link, base || undefined);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error('只允许 HTTP(S) 且网址不能含凭据');
  return url.href;
}
function encode(value: any, charset: string) {
  return String(value)
    .split(/(%[\da-f]{2})/i)
    .map((part) =>
      /^%../.test(part)
        ? part
        : Array.from(iconv.encode(part, charset), (b) =>
            /^[\w.~-]$/.test(String.fromCharCode(b))
              ? String.fromCharCode(b)
              : '%' + b.toString(16).padStart(2, '0').toUpperCase(),
          ).join(''),
    )
    .join('');
}
const dict = (v: any) => (typeof v === 'string' && v ? JSON.parse(v) : v || {});
export async function build(t: Task, c: Dict, params: Dict) {
  const q = t.query;
  const upstream =
    t.next ||
    (t.action === 'chapterList'
      ? q.chapterListUrl || q.tocUrl || q.detailUrl || q.url
      : t.action === 'bookDetail'
        ? q.detailUrl || q.url
        : q.url);
  if (String(upstream).startsWith('#')) return null;
  let info = c.requestInfo || upstream;
  if (typeof info === 'string' && info.trimStart().startsWith('@js:'))
    info = await script(
      info.slice(info.indexOf('@js:') + 4),
      c,
      params,
      upstream,
    );
  if (typeof info === 'string') info = { url: info };
  if (!object(info) || !info.url)
    throw Error('依赖缺失 · 请补录上一步 URL 或 requestInfo');
  const opts = { ...c, ...info };
  const view = !!(
    opts.useWebView ||
    opts.webView ||
    /webview/i.test(opts.parserID)
  );
  const delay = Math.min(10, Math.max(0, Number(opts.webViewJsDelay) || 0));
  if (view && opts.webViewJs?.trim() && opts.webViewJs.trim() !== 'document.documentElement.outerHTML')
    throw Error(
      '未支持 WebView 脚本 · 仅可读取 document.documentElement.outerHTML',
    );
  const charset = opts.requestParamsEncode || opts.encoding || 'utf8';
  const vars: Dict = {
    ...q,
    ...t.filters,
    filter: Object.values(t.filters)[0],
    keyWord: t.keyword,
    pageIndex: t.page,
    result: upstream,
  };
  const fill = (v: any, url = false) =>
    String(v).replace(
      /%@(?:keyWord|pageIndex|result|filter(?!s)|filters\.[\w]+|[\w]+)/g,
      (m) => {
        const key = m.slice(2).replace(/^filters\./, '');
        const value = vars[key];
        if (
          value == null ||
          (value === '' && !['keyWord', 'filter'].includes(key)) ||
          !Object.hasOwn(vars, key)
        )
          throw Error('依赖缺失 · params.queryInfo / filters.' + key);
        return url && key !== 'result' ? encode(value, charset) : String(value);
      },
    );
  let url = absolute(t.next || fill(info.url, true), c.host);
  if (/(?:[/?=&])undefined(?:[/?&#]|$)/.test(url))
    throw Error('依赖缺失 · 请求地址含 undefined，请检查 params.queryInfo');
  const method =
    opts.POST === true ||
    opts.POST === 1 ||
    String(opts.method).toUpperCase() === 'POST'
      ? 'POST'
      : 'GET';
  const headers = new Headers(
    mergeHeaders(t.source.httpHeaders, c.httpHeaders, info.httpHeaders),
  );
  const pairs = Object.entries(dict(opts.httpParams))
    .map(([k, v]) => {
      if (v == null) throw Error('依赖缺失 · httpParams.' + k);
      return encode(k, charset) + '=' + encode(fill(v), charset);
    })
    .join('&');
  if (method === 'GET' && pairs)
    url = url.split('#')[0] + (url.includes('?') ? '&' : '?') + pairs;
  const body = method === 'POST' ? pairs : undefined;
  if (body !== undefined && !headers.has('content-type'))
    headers.set('content-type', 'application/x-www-form-urlencoded');
  const headerData: Dict = {};
  headers.forEach((v, k) => {
    headerData[k] = v;
  });
  if (view && (method !== 'GET' || Object.keys(headerData).length))
    throw Error('未支持 WebView 自定义请求头或 POST');
  const fingerprint = hash([method, url, body, headerData, view, delay]);
  const key = hash([
    t.id,
    t.alias,
    t.action,
    t.path,
    t.query,
    t.keyword,
    t.filters,
    t.page,
    t.next || '',
    fingerprint,
    opts.responseEncode || opts.responseEncoding || opts.encoding,
    charset,
  ]);
  const summary = {
    method,
    url: redact(url),
    params: redact(pairs),
    headers: Object.keys(headerData).filter((k) => !sensitive.test(k)),
    redirects: [] as { status: number; from: string; to: string }[],
    fingerprint,
  };
  return {
    url,
    method,
    body,
    headers,
    key,
    view,
    delay,
    summary,
    encoding: opts.responseEncode || opts.responseEncoding || opts.encoding,
  };
}
type Snapshot = {
  issue?: string;
  raw: string;
  final: string;
  status: number;
  encoding: string;
  cookieState: string;
  context: Dict;
};
export class Network {
  constructor(
    private render?: (
      id: string,
      url: string,
      delay: number,
    ) => Promise<{ raw: string; final: string; status: number; issue?: string }>,
    private viewState?: (id: string, url: string) => Promise<string>,
    private route?: (url:string)=>Promise<string>,
  ) {}
  jars = new Map<string, CookieJar>();
  snapshots = new Map<string, Snapshot>();
  async get(t: Task, req: NonNullable<Awaited<ReturnType<typeof build>>>) {
    let { url, method, body } = req;
    const jar = this.jars.get(t.id) || new CookieJar();
    this.jars.set(t.id, jar);
    const state = () =>
      hash(
        jar
          .serializeSync()
          ?.cookies.map(({ key, value, domain, path }) => [
            key,
            value,
            domain,
            path,
          ]),
      );
    if (t.replay) {
      const saved = this.snapshots.get(req.key);
      if (!saved)
        throw Error(
          '无匹配快照 · 请检查地址、参数、页码、筛选、请求头和上下文',
        );
      const live =
        req.view && this.viewState ? await this.viewState(t.id, url) : state();
      if (saved.cookieState !== live)
        throw Error('快照不匹配 · Cookie 状态已变');
      return saved;
    }
    if (req.view) {
      if (!this.render) throw Error('未支持 WebView · 需桌面应用');
      const rendered = await this.render(t.id, url, req.delay);
      return this.save(req.key, {
        ...rendered,
        encoding: 'WebView DOM',
        cookieState: this.viewState ? await this.viewState(t.id, url) : state(),
        context: { query: t.query, filters: t.filters, page: t.page },
      });
    }
    const headers = new Headers(req.headers);
    const signal = AbortSignal.timeout(18000);
    for (let i = 0; i < 10; i++) {
      const h = new Headers(headers);
      const cookie = jar.getCookieStringSync(url);
      if (cookie && !h.has('cookie')) h.set('cookie', cookie);
      const flow = begin(
        '香色',
        'HTTP',
        method,
        url,
        Object.fromEntries(h.entries()),
        body == null ? undefined : String(body),
      );
      let dispatcher: ProxyAgent | undefined;
      try {
        const proxy=await this.route?.(url);
        flow.update({proxy:proxy || '直连'});
        if(proxy) dispatcher=new ProxyAgent(proxy);
        const res = await withPeer(() => flow.update, () => fetch(url, {
          ...(dispatcher ? {dispatcher} : {}),
          method,
          headers: h,
          body,
          redirect: 'manual',
          signal,
        }));
        const response = fields(Object.fromEntries(res.headers.entries()));
        if (res.headers.has('set-cookie'))
          response['set-cookie'] = res.headers.getSetCookie().join('\n');
        flow.update({ status: res.status, response });
        for (const c of res.headers.getSetCookie())
          jar.setCookieSync(c, url, { ignoreError: true });
        const location = res.headers.get('location');
        if (location && [301, 302, 303, 307, 308].includes(res.status)) {
          await res.body?.cancel();
          const target = absolute(location, url);
          req.summary.redirects.push({
            status: res.status,
            from: redact(url),
            to: redact(target),
          });
          if (new URL(target).origin !== new URL(url).origin) {
            if (body && [307, 308].includes(res.status))
              throw Error('已阻止跨域转发 POST 正文');
            const keys: string[] = [];
            headers.forEach((_, key) => keys.push(key));
            for (const key of keys)
              if (!['accept', 'accept-language', 'user-agent'].includes(key))
                headers.delete(key);
            headers.delete('cookie');
            headers.delete('authorization');
          }
          if ([301, 302, 303].includes(res.status)) {
            method = 'GET';
            body = undefined;
            headers.delete('content-type');
          }
          flow.finish({ note: '重定向' });
          url = target;
          continue;
        }
        const parts: Buffer[] = [];
        let size = 0;
        const reader = res.body?.getReader();
        while (reader) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 6 * 1024 * 1024) {
            await reader.cancel();
            throw Error('响应超过 6 MiB');
          }
          parts.push(Buffer.from(value));
        }
        const bytes = Buffer.concat(parts);
        const encoding =
          req.encoding ||
          /charset=["']?([\w-]+)/i.exec(
            (res.headers.get('content-type') || '') +
              ' ' +
              bytes.subarray(0, 2048).toString('latin1'),
          )?.[1] ||
          'utf8';
        const saved = {
          issue: accessIssue(res.status, response),
          raw: iconv.decode(bytes, encoding),
          final: res.url,
          status: res.status,
          encoding,
          cookieState: state(),
          context: {
            query: t.query,
            filters: t.filters,
            keyword: t.keyword,
            page: t.page,
          },
        };
        flow.finish({ body: saved.raw, size });
        return this.save(req.key, saved);
      } catch (error) {
        flow.finish({ error: String(error) });
        throw error;
      } finally {
        void dispatcher?.destroy();
      }
    }
    throw Error('重定向循环或超过 10 次');
  }
  save(key: string, saved: Snapshot) {
    this.snapshots.set(key, saved);
    while (
      this.snapshots.size > 120 ||
      Array.from(this.snapshots.values()).reduce(
        (n, x) => n + x.raw.length,
        0,
      ) >
        32 * 1024 * 1024
    )
      this.snapshots.delete(this.snapshots.keys().next().value!);
    return saved;
  }
}

export function mergeHeaders(...layers: unknown[]): Dict {
  const values = new Map<string, [string, string]>();
  for (const layer of layers) {
    if (layer == null || layer === '') continue;
    const headers = typeof layer === 'string' ? JSON.parse(layer) : layer;
    if (!object(headers)) throw Error('httpHeaders 需要 JSON 对象');
    for (const [name, v] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      const pair = values.get(lower);
      values.set(lower, [pair?.[0] ?? name, String(v)]);
    }
  }
  return Object.fromEntries(values.values());
}
