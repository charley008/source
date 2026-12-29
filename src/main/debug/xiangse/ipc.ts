import { accessIssue } from '../../../shared/accessIssue';
import { configureProxy, resolveRoute } from '../source-proxy';
import {fields, observeWebView, sendTraffic} from '../traffic';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { BrowserWindow, ipcMain, session } from 'electron';
import type { Task, Page } from '../../../shared/xiangse';

let worker: Worker | undefined,
  view: BrowserWindow | undefined,
  cancel: (() => void) | undefined;
let generation = 0;
async function render({
  id,
  url,
  delay,
}: {
  id: string;
  url: string;
  delay: number;
}) {
  const version = generation;
  const origin = new URL(url).origin;
  if (!/^https?:/.test(origin)) throw Error('只允许 HTTP(S)');
  const ses = session.fromPartition('xiangse-' + generation + '-' + id, {
    cache: false,
  });
  await configureProxy(ses);
  if (version !== generation) throw Error('用户取消');
  ses.setPermissionRequestHandler((_w, _p, allow) => allow(false));
  ses.setPermissionCheckHandler(() => false);
  ses.removeAllListeners('will-download');
  ses.on('will-download', (e) => e.preventDefault());
  ses.webRequest.onBeforeRequest((d, cb) =>
    cb({
      cancel:
        new URL(d.url).origin !== origin ||
        ['image', 'media', 'font', 'subFrame'].includes(d.resourceType),
    }),
  );
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: ses,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      disableDialogs: true,
      backgroundThrottling: false,
    },
  });
  view = win;
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, target) => {
    if (new URL(target).origin !== origin) e.preventDefault();
  });
  let status = 0;
  let issue: string | undefined;
  ses.webRequest.onHeadersReceived((details, done) => {
    if (details.resourceType === 'mainFrame' && details.webContentsId === wc.id) {
      issue = accessIssue(details.statusCode, fields(details.responseHeaders || {}));
    }
    done({});
  });
  wc.on('did-navigate', (_e, _url, code) => {
    status = code;
  });
  let finishTraffic: ReturnType<typeof observeWebView> | undefined;
  try {
    try {
      await wc.loadURL('about:blank');
      wc.debugger.attach('1.3');
      await wc.debugger.sendCommand('Network.enable');
      finishTraffic = observeWebView(wc.debugger, '香色 WebView', undefined, ses);
    } catch { /* Debug capture is optional. */ }
    await win.loadURL(url);
    await new Promise((resolve) => setTimeout(resolve, delay * 1000));
    const raw = await wc.executeJavaScriptInIsolatedWorld(101, [
      { code: 'document.documentElement.outerHTML' },
    ]);
    if (typeof raw !== 'string' || raw.length > 6000000)
      throw Error('WebView 响应为空或过大');
    return { raw, status, final: wc.getURL(), issue };
  } finally {
    ses.webRequest.onHeadersReceived(null);
    await finishTraffic?.();
    if (!win.isDestroyed()) win.destroy();
    if (view === win) view = undefined;
  }
}
export function stop() {
  cancel?.();
  view?.destroy();
  worker?.terminate();
  worker = undefined;
  generation++;
}
ipcMain.handle('xs:stop', () => stop());
ipcMain.handle('xs:page', (_e, task: Task, previous: Page[]) => {
  if (cancel) stop();
  const w = (worker ??= new Worker(
    path.join(
      __dirname,
      process.env.NODE_ENV === 'development'
        ? 'xiangse.bundle.dev.js'
        : 'xiangse.js',
    ),
    { resourceLimits: { maxOldGenerationSizeMb: 384 } },
  ));
  return new Promise((resolve, reject) => {
    const end = (err?: Error, value?: Page) => {
      clearTimeout(timer);
      w.removeAllListeners('message');
      w.removeAllListeners('error');
      w.removeAllListeners('exit');
      cancel = undefined;
      if (err) reject(err);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      end(Error('单页超时，已终止'));
      stop();
    }, 45000);
    cancel = () => end(Error('用户取消'));
    w.once('error', (e) => {
      worker = undefined;
      end(e);
    });
    w.once('exit', () => {
      worker = undefined;
      end(Error('执行环境已退出'));
    });
    w.on('message', async (msg) => {
      if (msg.traffic) return sendTraffic(msg.traffic);
      if (msg.route) {
        try { w.postMessage({route:await resolveRoute(msg.route)}) }
        catch(e){ w.postMessage({error:String(e)}) }
      } else if (msg.cookies) {
        try {
          const { id, url } = msg.cookies;
          const cookies = await session
            .fromPartition('xiangse-' + generation + '-' + id)
            .cookies.get({ url });
          const state = createHash('sha256')
            .update(
              JSON.stringify(
                cookies.map(({ name, value, domain, path }) => [
                  name,
                  value,
                  domain,
                  path,
                ]),
              ),
            )
            .digest('hex');
          if (worker === w) w.postMessage({ state });
        } catch (e) {
          if (worker === w) w.postMessage({ error: String(e) });
        }
      } else if (msg.view) {
        try {
          const result = await render(msg.view);
          if (worker === w) w.postMessage(result);
        } catch (e) {
          if (worker === w) w.postMessage({ error: String(e) });
        }
      } else end(undefined, msg.page);
    });
    w.postMessage({ task, previous });
  });
});
