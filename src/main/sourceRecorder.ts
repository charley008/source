import { configureProxy } from './debug/source-proxy';
import { app, BrowserWindow, ipcMain, Menu, session } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { accessIssue } from '../shared/accessIssue';
import { legadoAuthoringReference } from './ai/legado-authoring-reference';

function webUrl(value: string) {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('请输入 HTTP 或 HTTPS 地址');
  return url;
}

// Run a fixed DOM inspection in an isolated world. Keep link structure and
// short labels, without serializing scripts, forms' values or the full article.
function inspectPage() {
  function link(value: string) {
    try {
      const url = new URL(value, location.href);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return '';
      return redactUrl(url);
    } catch {
      return '';
    }
  }
  function redactUrl(url: URL) {
    for (const key of Array.from(url.searchParams.keys())) {
      if (
        !/^(p|page|offset|start|id|bid|q|key|keyword|search|searchkey|wd)$/i.test(
          key,
        )
      )
        url.searchParams.delete(key);
      else if (!/^\d{1,10}$/.test(url.searchParams.get(key) || ''))
        url.searchParams.set(key, 'REDACTED');
    }
    if (url.hash && !/^#[\w-]{1,48}$/.test(url.hash)) url.hash = '';
    return url.href;
  }
  const output: string[] = [];
  let size = 0;
  function walk(node: Element, depth: number) {
    if (depth > 24 || size > 13500 || node.closest('[contenteditable]')) return;
    const tag = node.localName;
    if (
      /^(script|style|template|iframe|svg|noscript|textarea|object|embed)$/.test(
        tag,
      )
    )
      return;
    const attributes = [
      'id',
      'class',
      'name',
      'type',
      'role',
      'rel',
      'method',
      'href',
      'src',
      'action',
    ].flatMap((key) => {
      const value = node.getAttribute(key);
      if (!value) return [];
      const safe = /^(href|src|action)$/.test(key)
        ? link(value)
        : value.slice(0, 120);
      return safe ? [key + '=' + JSON.stringify(safe)] : [];
    });
    const label = /^(a|button|h[1-4]|label)$/.test(tag)
      ? (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 72)
      : '';
    const entry =
      ' '.repeat(depth) +
      [tag, ...attributes].join(' ') +
      (label ? ' ' + JSON.stringify(label) : '');
    output.push(entry);
    size += entry.length + 1;
    // Repeated list items can otherwise crowd out navigation at the end.
    let previous = '';
    let count = 0;
    for (const child of Array.from(node.children)) {
      const signature = child.localName + ' ' + child.className;
      count = signature === previous ? count + 1 : 1;
      previous = signature;
      if (count <= 5) walk(child, depth + 1);
    }
  }
  if (document.body) walk(document.body, 0);
  return {
    url: redactUrl(new URL(location.href)),
    structure: output.join('\n'),
  };
}

export function registerSourceRecorder(mainWindow: () => BrowserWindow | null) {
  let browser: BrowserWindow | undefined;
  let response:
    | { url: string; method: string; status: number; issue?: string }
    | undefined;

  function register(channel: string, handle: (value?: any) => unknown) {
    ipcMain.handle('recorder:' + channel, (event, value) => {
      const owner = mainWindow();
      if (
        !owner ||
        event.sender !== owner.webContents ||
        event.senderFrame !== owner.webContents.mainFrame
      )
        throw new Error('录制操作只能从主窗口发起');
      return handle(value);
    });
  }

  register('open', async (address: string) => {
    const url = webUrl(address);
    if (!browser) {
      const isolated = session.fromPartition('recording-' + randomUUID());
      isolated.setPermissionRequestHandler((_contents, _permission, callback) =>
        callback(false),
      );
      isolated.setPermissionCheckHandler(() => false);
      isolated.on('will-download', (event) => event.preventDefault());
      const win = new BrowserWindow({
        title: '录制书源',
        width: 960,
        height: 760,
        webPreferences: {
          session: isolated,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      browser = win;
      const owner = mainWindow();
      const closeWithOwner = () => win.destroy();
      owner?.once('closed', closeWithOwner);
      win.on('closed', () => {
        owner?.removeListener('closed', closeWithOwner);
        browser = undefined;
        response = undefined;
        isolated.webRequest.onHeadersReceived(null);
      });
      isolated.webRequest.onHeadersReceived((details, callback) => {
        if (
          details.resourceType === 'mainFrame' &&
          details.webContentsId === win.webContents.id
        ) {
          const headers = Object.fromEntries(
            Object.entries(details.responseHeaders || {}).map(
              ([key, values]) => [key, values.join(', ')],
            ),
          );
          response = {
            url: details.url,
            method: details.method,
            status: details.statusCode,
            issue: accessIssue(details.statusCode, headers),
          };
        }
        callback({});
      });
      const allowed = (event: Electron.Event, target: string) => {
        try {
          webUrl(target);
        } catch {
          event.preventDefault();
        }
      };
      win.webContents.on('will-navigate', allowed);
      win.webContents.on('will-redirect', allowed);
      win.webContents.setWindowOpenHandler(({ url: target }) => {
        // _blank book links stay in the recording window.
        try {
          void win.loadURL(webUrl(target).href).catch(() => {});
        } catch {
          /* unsupported URL */
        }
        return { action: 'deny' };
      });
      win.setMenu(
        Menu.buildFromTemplate([
          {
            label: '返回',
            click: () => {
              if (win.webContents.navigationHistory.canGoBack())
                win.webContents.navigationHistory.goBack();
            },
          },
          { label: '重新加载', role: 'reload' },
          { label: '标记当前页面', click: () => mainWindow()?.focus() },
        ]),
      );
    }
    browser.focus();
    await configureProxy(browser.webContents.session);
    await browser.loadURL(url.href);
  });
  register('focus', () => browser?.focus());
  register('close', () => browser?.destroy());
  register('capture', async () => {
    const contents = browser?.webContents;
    if (!contents || contents.isLoadingMainFrame())
      throw new Error('请打开网页并等待加载完成');
    const url = webUrl(contents.getURL());
    const current = response;
    if (current?.issue) throw new Error(current.issue);
    if (current && current.status >= 400)
      throw new Error('页面请求失败，HTTP ' + current.status);
    const page = await contents.executeJavaScriptInIsolatedWorld(1001, [
      { code: '(' + inspectPage.toString() + ')()' },
    ]);
    if (contents.isDestroyed() || contents.getURL() !== url.href)
      throw new Error('页面已切换，请重新采集');
    if (!page.structure) throw new Error('当前页面没有可采集的 HTML 结构');
    const sameDocument =
      current && current.url.split('#')[0] === url.href.split('#')[0];
    return {
      ...page,
      method: sameDocument ? current.method : '',
      status: sameDocument ? current.status : 0,
    };
  });
  register('knowledge', async () => {
    const name = 'Legado书源规则说明.md';
    const root = app.isPackaged ? process.resourcesPath : app.getAppPath();
    const content = (await readFile(join(root, 'docs', name), 'utf8'))
      .replace(/\r\n/g, '\n');
    const chapters = content.split(/(?=^## )/m);
    const syntax = chapters.find(chapter => /^## 1、语法说明/.test(chapter));
    const ruleChapters = chapters.filter(chapter =>
      /^## (3|4|6|7|8)、/.test(chapter),
    );
    const relevant = [syntax, ...ruleChapters]
      .filter((chapter): chapter is string => Boolean(chapter))
      .map(chapter => chapter.trim().slice(0, 2400))
      .join('\n\n');
    const excerpt = [legadoAuthoringReference, relevant || content.slice(0, 9000)]
      .join('\n\n');
    return { name, excerpt };
  });
}
