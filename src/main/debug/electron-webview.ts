import { configureProxy } from './source-proxy';
import {observeWebView} from './traffic';
import { createHash } from 'node:crypto';
import { BrowserWindow, session, type Session } from 'electron';
export interface WebViewResult {
  success: boolean;
  networkBody?: string;
  statusCode?: number;
  responseTime?: number;
  headers?: Record<string, string>;
  body?: string;
  url?: string;
  error?: string;
}

export interface WebViewOptions {
  hasStaticContent?: (html: string) => boolean;
  trace?: (message: string) => void;
  javaScript?: string;
  headers?: Record<string, string>;
  delayTime?: number;
  timeout?: number;
  html?: string;
  url: string;
  sourceKey: string;
}

const configuredSessions = new WeakSet<Session>();
const readHtml = 'document.documentElement.outerHTML';
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function isHttp(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export function getSession(sourceKey: string): Session {
  const key = createHash('sha256').update(sourceKey).digest('hex');
  const browserSession = session.fromPartition('legado-view-' + key);
  if (!configuredSessions.has(browserSession)) {
    browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    browserSession.setPermissionCheckHandler(() => false);
    browserSession.on('will-download', event => event.preventDefault());
    configuredSessions.add(browserSession);
  }
  return browserSession;
}

export async function renderElectronWebView(options: WebViewOptions): Promise<WebViewResult> {
  const { url, sourceKey, headers = {}, javaScript, delayTime = 0, timeout = 60000, trace } = options;
  if (!isHttp(url) && !(options.html && url === 'about:blank')) return { success: false, error: 'Electron WebView 仅支持 HTTP(S) 页面' };

  const started = Date.now();
  let window: BrowserWindow | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let statusCode: number | undefined;
  let responseHeaders: Record<string, string> = {};
  let documentId: string | undefined;
  let rawBody: Promise<string | undefined> | undefined;
  let capturedBody: string | undefined;
  let contentTimer: ReturnType<typeof setTimeout> | undefined;
  let useDocument!: (html: string) => void;
  const readyDocument = new Promise<string>(resolve => { useDocument = resolve; });
  let body: string | undefined;
  let finalUrl = url;

  let finishTraffic: ReturnType<typeof observeWebView> | undefined;
  let failure: string | undefined;
  let loadedAt = 0, scriptAt = 0;
  try {
    const ses = getSession(sourceKey);
    await configureProxy(ses);
    window = new BrowserWindow({
      show: false,
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        disableDialogs: true,
      },
    });
    const contents = window.webContents;
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, target) => {
      if (!isHttp(target)) event.preventDefault();
    });
    contents.on('will-redirect', (event, target) => {
      if (!isHttp(target)) event.preventDefault();
    });
    contents.on('did-navigate', (_event, target, status) => {
      finalUrl = target;
      statusCode = status;
    });

    // A hidden window may not have a renderer until its first navigation.
    await contents.loadURL('about:blank');
    const network = contents.debugger;
    network.attach('1.3');
    await network.sendCommand('Network.enable', { maxTotalBufferSize: 8_000_000, maxResourceBufferSize: 6_000_000 });
    const { frameTree } = await network.sendCommand('Page.getFrameTree');
    const mainFrameId = frameTree.frame.id;
    finishTraffic = observeWebView(network, '阅读 WebView', mainFrameId, ses);
    await network.sendCommand('Fetch.enable', {
      patterns: [{ urlPattern: '*', resourceType: 'Fetch', requestStage: 'Response' }],
    }).catch(() => {});
    network.on('message', (_event, method, event) => {
      if (method === 'Network.requestWillBeSent' && event.type === 'Document' && event.frameId === mainFrameId) {
        documentId = event.requestId;
        rawBody = undefined;
        capturedBody = undefined;
        responseHeaders = {};
        statusCode = undefined;
        trace?.('Electron WebView ' + event.request.method + ' ' + event.request.url.split(/[?#]/)[0]);
      } else if (method === 'Network.responseReceived' && documentId && event.requestId === documentId) {
        statusCode = event.response.status;
        for (const [name, value] of Object.entries(event.response.headers)) {
          const key = name.toLowerCase();
          if (['content-type', 'content-length', 'x-challenge', 'cf-mitigated', 'cf-ray', 'retry-after'].includes(key)) {
            responseHeaders[key] = String(value);
          }
        }
        trace?.('Electron WebView HTTP ' + statusCode + ' ' + JSON.stringify(responseHeaders));
      } else if (method === 'Network.loadingFinished' && documentId && event.requestId === documentId) {
        const completed = documentId;
        rawBody = network.sendCommand('Network.getResponseBody', { requestId: completed })
          .then(result => result.base64Encoded
            ? Buffer.from(result.body, 'base64').toString('utf8') : result.body as string)
          .then(text => {
            if (documentId === completed) capturedBody = text;
            if (options.hasStaticContent && documentId === completed && statusCode === 200 &&
                !responseHeaders['x-challenge'] && !javaScript && !options.html) {
              clearTimeout(contentTimer);
              contentTimer = setTimeout(() => {
                if (documentId !== completed || loadedAt || !text) return;
                try {
                  if (options.hasStaticContent?.(text)) useDocument(text);
                } catch {
                  // Leave unsupported selectors to the regular rule parser.
                }
              }, 4000);
            }
            return text;
          })
          .catch(() => undefined);
      }
    });

    const extraHeaders: string[] = [];
    let userAgent: string | undefined;
    for (const [name, value] of Object.entries(headers)) {
      if (!/^[\w-]+$/.test(name) || /[\r\n]/.test(value)) continue;
      if (name.toLowerCase() === 'user-agent') userAgent = value;
      else if (!/^(?:host|content-length|connection|accept-encoding)$/i.test(name)) extraHeaders.push(name + ': ' + value);
    }
    const render = async () => {
      let finish: () => void = () => {};
      const loaded = new Promise<void>(resolve => { finish = resolve; });
      contents.once('did-finish-load', finish);
      try {
        const navigation = contents.loadURL(url, { userAgent, extraHeaders: extraHeaders.join('\n') })
          .catch(error => {
            // Normal page scripts can start a new navigation before loadURL settles.
            if (!String(error).includes('ERR_ABORTED')) throw error;
            return loaded;
          });
        const snapshot = await Promise.race([navigation, readyDocument]);
        if (snapshot && snapshot === capturedBody) {
          trace?.('主文档已完整返回并匹配正文，页面仍在加载，使用原始 HTML 解析正文');
          body = snapshot;
          return;
        }
        if (snapshot) await navigation;
      } finally {
        contents.removeListener('did-finish-load', finish);
      }
      loadedAt = Date.now();
      await delay(delayTime);
      if (options.html) {
        await contents.executeJavaScript(
          `document.open(); document.write(${JSON.stringify(options.html)}); document.close(); void 0`
        );
        await delay(500);
      }
      scriptAt = Date.now();
      const script = javaScript || readHtml;
      for (let attempt = 0; attempt < 21; attempt++) {
        const value = await contents.executeJavaScript(script);
        if (value !== null && value !== undefined) {
          body = String(value);
          return;
        }
        if (attempt < 20) await delay(500);
      }
      body = await contents.executeJavaScript(readHtml);
      throw new Error('webJs 等待超时，未返回内容');
    };

    const operation = async () => {
      await render();
      return await rawBody;
    };
    const networkBody = await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Electron WebView 请求超时')), timeout);
      }),
    ]);
    return { success: true, body, url: finalUrl, statusCode, headers: responseHeaders, networkBody, responseTime: Date.now() - started };
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    return {
      success: false, body, url: finalUrl, statusCode, headers: responseHeaders, networkBody: capturedBody,
      error: error instanceof Error ? error.message : String(error),
      responseTime: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
    clearTimeout(contentTimer);
    const end = Date.now();
    const timing = [
      '总计 ' + (end-started) + ' ms',
      '窗口及页面加载 ' + ((loadedAt || end)-started) + ' ms',
      loadedAt && '延迟及准备 ' + ((scriptAt || end)-loadedAt) + ' ms',
      scriptAt && '脚本及读取 ' + (end-scriptAt) + ' ms',
    ].filter(Boolean).join(' · ');
    await finishTraffic?.(failure, timing, !options.html && (!javaScript || javaScript===readHtml) ? body : undefined);
    if (window && !window.isDestroyed()) window.destroy();
  }
}
