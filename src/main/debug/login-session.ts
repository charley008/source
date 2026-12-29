import { app, BrowserWindow, safeStorage } from 'electron';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { Cookie, CookieJar } from 'tough-cookie';
import { getSession } from './electron-webview';
import { configureProxy } from './source-proxy';
import { httpRequest, RequestOptions } from './http-client';
import { executeJs } from './rule-parser';

const sessions = new Map<string, ReturnType<typeof createAccount>>();
function cookieUrl(c: Electron.Cookie) {
  return (
    (c.secure ? 'https://' : 'http://') + c.domain!.replace(/^\./, '') + c.path
  );
}
function details(c: Electron.Cookie) {
  return {
    url: cookieUrl(c),
    name: c.name,
    value: c.value,
    path: c.path,
    domain: c.hostOnly ? undefined : c.domain,
    secure: c.secure,
    httpOnly: c.httpOnly,
    sameSite: c.sameSite,
    expirationDate: c.expirationDate,
  };
}
function createAccount(key: string) {
  const ses = getSession(key);
  const file = path.join(
    app.getPath('userData'),
    'account-' + createHash('sha256').update(key).digest('hex'),
  );
  const state = {
    saved: false,
    verified: null as boolean | null,
    win: null as BrowserWindow | null,
    warning: '',
  };
  const ready = (async () => {
    if (fs.existsSync(file)) {
      const cookies: Electron.Cookie[] = JSON.parse(
        safeStorage.decryptString(fs.readFileSync(file)),
      );
      for (const c of cookies)
        if (!c.expirationDate || c.expirationDate > Date.now() / 1000)
          await ses.cookies.set(details(c));
      state.saved = true;
    }
  })().catch(() => {
    state.warning = '本地登录数据无法恢复，请重新登录并同步';
  });
  async function save() {
    const cookies = await ses.cookies.get({});
    if (!state.saved) return;
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' &&
        safeStorage.getSelectedStorageBackend() === 'basic_text')
    ) {
      state.warning = '系统加密不可用，仅本次有效';
      return;
    }
    fs.writeFileSync(
      file + '.tmp',
      safeStorage.encryptString(JSON.stringify(cookies)),
      { mode: 0o600 },
    );
    fs.renameSync(file + '.tmp', file);
  }
  ses.cookies.on('changed', () => {
    state.verified = null;
    if (state.saved)
      void save().catch(() => {
        state.warning = 'Cookie 保存失败';
      });
  });
  return { ses, state, ready, save, file };
}
async function account(key: string) {
  if (!sessions.has(key)) sessions.set(key, createAccount(key));
  const a = sessions.get(key)!;
  await a.ready;
  return a;
}
export async function loginRequest(key: string, options: RequestOptions) {
  const { ses } = await account(key);
  const jar = new CookieJar();
  for (const c of await ses.cookies.get({})) {
    jar.setCookieSync(
      new Cookie({
        key: c.name,
        value: c.value,
        path: c.path,
        domain: c.hostOnly ? undefined : c.domain?.replace(/^\./, ''),
        secure: c.secure,
        httpOnly: c.httpOnly,
        expires: c.expirationDate
          ? new Date(c.expirationDate * 1000)
          : 'Infinity',
      }),
      cookieUrl(c),
      { ignoreError: true },
    );
  }
  const changes: Array<{ url: string; line: string }> = [];
  const result = await httpRequest({
    ...options,
    jar,
    onCookie: (url, line) => changes.push({ url, line }),
  });
  for (const { url, line } of changes) {
    const c = new CookieJar().setCookieSync(line, url, { ignoreError: true });
    if (!c) continue;
    const expires = c.expiryTime();
    await ses.cookies
      .set({
        url,
        name: c.key,
        value: c.value,
        path: c.path || '/',
        domain: c.hostOnly ? undefined : c.domain || undefined,
        httpOnly: c.httpOnly,
        secure: c.secure,
        expirationDate: Number.isFinite(expires)
          ? Math.max(1, expires! / 1000)
          : undefined,
        sameSite:
          c.sameSite === 'none'
            ? 'no_restriction'
            : c.sameSite === 'strict'
              ? 'strict'
              : c.sameSite === 'lax'
                ? 'lax'
                : 'unspecified',
      })
      .catch(() => {
        /* Chromium rejects invalid Set-Cookie attributes */
      });
  }
  return result;
}
export async function prepareLogin(key: string) {
  await account(key);
}

export async function manageLogin(
  source: any,
  action: string,
  index?: number,
  value?: string,
) {
  const key = JSON.stringify([
    source.bookSourceUrl,
    source.__debugSession || source.bookSourceName,
  ]);
  const { ses, state, save, file } = await account(key);
  const base = new URL(source.bookSourceUrl);
  const target = new URL(source.loginUrl.trim(), base);
  if (![base, target].every((u) => /^https?:$/.test(u.protocol)))
    throw Error('仅支持 HTTP/HTTPS 登录地址');
  if (action === 'open') {
    if (state.win) {
      state.win.focus();
      return;
    }
    await configureProxy(ses);
    const win = new BrowserWindow({
      width: 960,
      height: 760,
      autoHideMenuBar: true,
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    state.win = win;
    win.on('closed', () => {
      state.win = null;
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guard = (e: Electron.Event, url: string) => {
      if (!/^https?:\/\//i.test(url)) e.preventDefault();
    };
    win.webContents.on('will-navigate', guard);
    win.webContents.on('will-redirect', guard);
    await win.loadURL(target.href);
    return;
  }
  if (action === 'logout') {
    state.warning = '';
    state.saved = false;
    state.verified = null;
    state.win?.destroy();
    fs.rmSync(file, { force: true });
    await ses.clearStorageData();
    await ses.clearCache();
  }
  if (action === 'sync') {
    state.win?.destroy();
    state.warning = '';
    state.saved = true;
    state.verified = null;
    await save();
    if (source.loginCheckJs?.trim()) {
      try {
        const res = await loginRequest(key, { url: base.href, timeout: 15000 });
        if (!res.success || !res.body) throw Error('验证请求未成功');
        const body = res.body;
        const check = executeJs(
          source.loginCheckJs.trim().replace(/^@js:|^<js>|<\/js>$/gi, ''),
          { result: body, src: body, baseUrl: base.href, variables: {} },
        );
        if (check === true || check === 'true') state.verified = true;
        else if (check === false || check === 'false') state.verified = false;
        else state.warning ||= '验证脚本未返回明确结果，已保留同步的 Cookie。';
      } catch {
        state.warning ||= '登录验证请求或脚本执行失败，已保留同步的 Cookie。';
      }
    }
  }
  const list = async () =>
    (await ses.cookies.get({})).filter((c) => {
      const domain = c.domain?.replace(/^\./, '');
      return (
        domain &&
        (base.hostname === domain ||
          (!c.hostOnly && base.hostname.endsWith('.' + domain)))
      );
    });
  if (action === 'edit' || action === 'delete') {
    const c = (await list())[index!];
    if (!c || JSON.stringify(c) !== source.expectedCookie)
      throw Error('Cookie 已变化，请重新打开');
    await ses.cookies.set({
      ...details(c),
      ...(action === 'delete' ? { expirationDate: 1 } : { value: value! }),
    });
    await save();
  }
  const cookies = await list();
  return {
    status: !state.saved
      ? '登录'
      : state.verified === false
        ? '登录失效'
        : !cookies.length
          ? '登录'
          : state.verified === true
            ? '已登录'
            : '已同步',
    warning: state.warning,
    cookies: action === 'status' ? [] : cookies,
  };
}
