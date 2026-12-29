import { chromiumDetails } from './connection-details';
import * as iconv from 'iconv-lite';
import { randomUUID } from 'node:crypto';
import type { Flow, Update, Fields } from '../../shared/traffic';

let publish: (event: Update) => void = () => {};
export function setTrafficSink(fn: typeof publish) {
  publish = fn;
}
export function sendTraffic(event: Update) {
  try {
    publish(event);
  } catch {
    /* Closing the inspector must not interrupt a test. */
  }
}
export function fields(headers: any): Fields {
  return Object.fromEntries(
    Object.entries(headers || {}).map(([k, v]) => [
      k.toLowerCase(),
      Array.isArray(v) ? v.join('\n') : String(v),
    ]),
  );
}
export function begin(
  source: string,
  kind: string,
  method: string,
  url: string,
  headers: any,
  payload?: string,
) {
  const id = randomUUID(),
    start = Date.now();
  const update = (patch: Partial<Flow>) => {
    sendTraffic({ ...patch, id });
  };
  update({
    start,
    source,
    kind,
    method,
    url,
    request: fields(headers),
    response: {},
    payload,
  });
  const finish = (patch: Partial<Flow>) =>
    update({ ms: Date.now() - start, ...patch });
  return { update, finish };
}

export function decodeNetworkBody(data: Buffer, contentType: string) {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (
    !mime.startsWith('text/') &&
    !/(?:json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|yaml)$/.test(
      mime,
    )
  ) {
    if (mime || data.includes(0)) return undefined;
  }
  const charset = /charset\s*=\s*["']?([^;"'\s]+)/i;
  const encoding =
    charset.exec(contentType)?.[1] ||
    charset.exec(data.subarray(0, 2048).toString('latin1'))?.[1] ||
    'utf8';
  return iconv.decode(data, iconv.encodingExists(encoding) ? encoding : 'utf8');
}

export function observeWebView(
  network: Electron.Debugger,
  source: string,
  mainFrameId?: string,
  browser?: Electron.Session,
) {
  type Entry = ReturnType<typeof begin> & {
    start: number;
    headers: Fields;
    extra?: Fields;
    done?: boolean;
    contentType?: string;
    parts?: Buffer[];
    stream?: Promise<Buffer | undefined>;
    bytes?: number;
    missing?: boolean;
    document?: boolean;
    prefetch?: boolean;
    saved?: boolean;
  };
  const active = new Map<string, Entry>();
  // CDP reuses the request ID for redirects. Extra headers may precede the base event.
  const queues = new Map<
    string,
    { hops: Entry[]; requests: Fields[]; responses: Fields[] }
  >();
  let lastDoc: Entry | undefined;
  const pending = new Set<Promise<void>>();
  const response = (r: any) => ({
    status: r.status,
    ...chromiumDetails(r),
    protocol: r.protocol,
    ip: r.remoteIPAddress,
    port: r.remotePort,
    response: fields(r.headers),
  });
  function message(_: unknown, method: string, e: any) {
    // Chromium reports link prefetch as Other, but exposes its body only
    // at the Fetch response stage. Continue the original request unmodified.
    if (method === 'Fetch.requestPaused') {
      const requestId = e.requestId;
      const entry = active.get(e.networkId);
      const resume = () =>
        network
          .sendCommand('Fetch.continueRequest', { requestId })
          .catch(() => {});
      if (!entry?.prefetch || e.responseStatusCode !== 200) {
        void resume();
        return;
      }
      const h = fields(
        Object.fromEntries(
          (e.responseHeaders || []).map((x: any) => [x.name, x.value]),
        ),
      );
      const mime = h['content-type'] || '';
      if (
        !/^text\/html|^application\/xhtml/i.test(mime) ||
        Number(h['content-length']) > 6000000
      ) {
        void resume();
        return;
      }
      void network
        .sendCommand('Fetch.getResponseBody', { requestId })
        .then((r) => {
          const body = r.base64Encoded
            ? decodeNetworkBody(Buffer.from(r.body, 'base64'), mime)
            : r.body;
          if (typeof body === 'string' && body.length) {
            entry.saved = true;
            entry.update({ body });
          }
        })
        .catch(() => {})
        .finally(resume);
      return;
    }
    const key = e.requestId;
    if (!key) return;
    let q = queues.get(key);
    if (!q) {
      q = { hops: [], requests: [], responses: [] };
      queues.set(key, q);
    }
    const flow = active.get(key);
    if (method === 'Network.requestWillBeSent') {
      if (flow && e.redirectResponse) {
        flow.done = true;
        flow.finish({
          ...response(e.redirectResponse),
          response: flow.extra || fields(e.redirectResponse.headers),
          ms: Math.round((e.timestamp - flow.start) * 1000),
          size: e.redirectResponse.encodedDataLength,
          note: '重定向',
        });
        active.delete(key);
      }
      const r = e.request;
      if (!/^https?:/i.test(r.url)) return;
      const item: Entry = {
        ...begin(
          source,
          e.type || 'WebView',
          r.method,
          r.url,
          r.headers,
          r.postData,
        ),
        start: e.timestamp,
        prefetch: e.type === 'Other',
        headers: fields(r.headers),
      };
      if (browser) void browser.resolveProxy(r.url).then(
        proxy => item.update({proxy: proxy === 'DIRECT' ? '直连' : proxy}),
        () => item.update({proxy:'解析失败'}),
      );
      if (
        e.type === 'Document' &&
        (!mainFrameId || e.frameId === mainFrameId)
      ) {
        item.document = true;
        lastDoc = item;
      }
      if (r.hasPostData && r.postData === undefined) {
        const task = network
          .sendCommand('Network.getRequestPostData', { requestId: key })
          .then((data) => item.update({ payload: data.postData }))
          .catch(() => item.update({ note: '浏览器未保留请求体' }));
        pending.add(task);
        void task.finally(() => pending.delete(task));
      }
      active.set(key, item);
      q.hops.push(item);
      const i = q.hops.length - 1;
      if (q.requests[i])
        item.update({ request: { ...item.headers, ...q.requests[i] } });
      if (q.responses[i]) {
        item.extra = q.responses[i];
        item.update({ response: item.extra });
      }
    } else if (method === 'Network.requestWillBeSentExtraInfo') {
      const h = fields(e.headers);
      const item = q.hops[q.requests.push(h) - 1];
      if (item) item.update({ request: { ...item.headers, ...h } });
    } else if (method === 'Network.responseReceivedExtraInfo') {
      const h = fields(e.headers);
      const item = q.hops[q.responses.push(h) - 1];
      if (item) {
        item.extra = h;
        item.update({ response: h });
      }
    } else if (flow && method === 'Network.responseReceived') {
      const headers = fields(e.response.headers);
      flow.contentType =
        flow.extra?.['content-type'] ||
        headers['content-type'] ||
        e.response.mimeType ||
        '';
      // Keep an independent copy for pages which immediately navigate again.
      if (flow.document && /html|xml|text\//i.test(flow.contentType!)) {
        flow.parts = [];
        flow.bytes = 0;
        flow.stream = network
          .sendCommand('Network.streamResourceContent', { requestId: key })
          .then((result) =>
            typeof result.bufferedData === 'string'
              ? Buffer.from(result.bufferedData, 'base64')
              : undefined,
          )
          .catch(() => undefined);
      }
      flow.update({
        ...response(e.response),
        response: flow.extra || fields(e.response.headers),
      });
    } else if (flow?.parts && method === 'Network.dataReceived' && e.data) {
      const part = Buffer.from(e.data, 'base64');
      flow.bytes = (flow.bytes || 0) + part.length;
      if (flow.bytes <= 6000000) flow.parts.push(part);
      else flow.parts = undefined;
    } else if (
      flow &&
      (method === 'Network.loadingFinished' ||
        method === 'Network.loadingFailed')
    ) {
      flow.done = true;
      flow.finish({
        ms: Math.round((e.timestamp - flow.start) * 1000),
        size: e.encodedDataLength,
        error: e.errorText,
      });
      active.delete(key);
      if (!e.errorText && !flow.saved) {
        const task = network
          .sendCommand('Network.getResponseBody', { requestId: key })
          .then((r) =>
            r.base64Encoded
              ? decodeNetworkBody(
                  Buffer.from(r.body, 'base64'),
                  flow.contentType || '',
                )
              : (r.body as string),
          )
          .then((body) => {
            if (
              !body &&
              flow.prefetch &&
              /html/i.test(flow.contentType || '') &&
              e.encodedDataLength > 0
            )
              throw Error('预加载未提供正文');
            return flow.update(
              body === undefined
                ? { note: '二进制响应，未展示正文' }
                : { body },
            );
          })
          .catch(async (error) => {
            const first = await flow.stream;
            if (first && flow.parts && (first.length || flow.bytes)) {
              const body = decodeNetworkBody(
                Buffer.concat([first, ...flow.parts]),
                flow.contentType || '',
              );
              if (body !== undefined) {
                flow.update({ body });
                return;
              }
            }
            flow.missing = true;
            flow.update({
              note: '浏览器未保留响应体 · ' + String(error.message || error),
            });
          })
          .finally(() => {
            flow.parts = undefined;
            flow.stream = undefined;
          });
        pending.add(task);
        void task.finally(() => pending.delete(task));
      }
    }
  }
  network.on('message', message);
  return async (reason?: string, timing?: string, fallback?: string) => {
    network.removeListener('message', message);
    for (const f of active.values())
      if (!f.done) f.finish({ error: '页面关闭时请求尚未完成' });

    if (lastDoc)
      lastDoc.update({ timing, ...(reason ? { note: reason } : {}) });
    if (pending.size)
      await Promise.race([
        Promise.allSettled(pending),
        new Promise((resolve) => setTimeout(resolve, 300)),
      ]);
    if (lastDoc?.missing && fallback)
      lastDoc.update({
        rendered: fallback,
        note: [reason, '原始响应不可用，响应体页显示渲染后的 DOM']
          .filter(Boolean)
          .join(' · '),
      });
  };
}
