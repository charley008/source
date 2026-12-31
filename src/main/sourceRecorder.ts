import { configureProxy } from './debug/source-proxy';
import { app, BrowserWindow, ipcMain, Menu, session } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { accessIssue } from '../shared/accessIssue';
import {
  buildRecordingKnowledge,
  recordingKnowledgeName,
} from './ai/recordingKnowledge';
import { recordedFormSearch } from './recordedSearch';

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

function publicExploreUrl(address: string) {
  const url = webUrl(address);
  for (const [key, value] of url.searchParams) {
    if (
      !/^(type|cat|category|sort|order|list|rank|page|p|id|genre|status)$/i.test(
        key,
      ) ||
      !/^[\p{L}\p{N}_-]{1,40}$/u.test(value)
    ) {
      throw new Error(
        '发现页地址含未确认的查询参数，请在书源草稿里手动配置该入口',
      );
    }
  }
  url.hash = '';
  return url.href;
}

// Submit the site's own form once. This preserves the browser's POST and charset behavior.
function submitSearch(keyword: string) {
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('form input'),
  ).filter(
    (input) =>
      !input.disabled &&
      !input.readOnly &&
      input.getClientRects().length &&
      (input.type === 'search' ||
        (input.type === 'text' &&
          /^(q|s|key|keyword|search|searchkey|query|searchword|wd)$/i.test(
            input.name,
          ))),
  );
  const candidates = inputs.filter((input) => {
    const form = input.form;
    if (
      !form ||
      form.querySelector('input[type=password]') ||
      !['get', 'post'].includes(form.method) ||
      form.enctype !== 'application/x-www-form-urlencoded'
    )
      return false;
    try {
      return new URL(form.action, location.href).origin === location.origin;
    } catch {
      return false;
    }
  });
  if (candidates.length !== 1) return false;
  const input = candidates[0];
  const form = input.form!;
  const button = Array.from(
    form.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      'button, input',
    ),
  ).find(
    (item) =>
      item.type === 'submit' &&
      !item.disabled &&
      !item.hasAttribute('formaction') &&
      !item.hasAttribute('formmethod') &&
      !item.hasAttribute('formtarget') &&
      !item.hasAttribute('formenctype') &&
      item.getClientRects().length,
  );
  if (form.target && form.target !== '_self') return false;
  input.value = keyword;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  setTimeout(
    () => HTMLFormElement.prototype.requestSubmit.call(form, button),
    0,
  );
  return true;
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
    | {
        id: number;
        url: string;
        method: string;
        status: number;
        issue?: string;
      }
    | undefined;
  let navigation:
    | {
        id: number;
        url: string;
        method: string;
        body?: string;
        contentType?: string;
      }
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

  async function openPage(address: string) {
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
        navigation = undefined;
        isolated.webRequest.onBeforeRequest(null);
        isolated.webRequest.onBeforeSendHeaders(null);
        isolated.webRequest.onHeadersReceived(null);
      });
      isolated.webRequest.onBeforeRequest((details, callback) => {
        if (
          details.resourceType === 'mainFrame' &&
          details.webContentsId === win.webContents.id &&
          navigation?.id !== details.id
        ) {
          navigation = {
            id: details.id,
            url: details.url,
            method: details.method,
          };
          if (details.method === 'POST') {
            const upload = details.uploadData || [];
            if (
              upload.length &&
              upload.every((part) => !!part.bytes) &&
              upload.reduce((total, part) => total + part.bytes!.length, 0) <=
                4096
            ) {
              navigation.body = Buffer.concat(
                upload.map((part) => part.bytes!),
              ).toString('latin1');
            }
          }
        }
        callback({});
      });
      isolated.webRequest.onBeforeSendHeaders((details, callback) => {
        if (navigation?.id === details.id && details.method === 'POST') {
          navigation.contentType = Object.entries(details.requestHeaders).find(
            ([key]) => key.toLowerCase() === 'content-type',
          )?.[1];
        }
        callback({});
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
            id: details.id,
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
  }
  register('open', openPage);
  register('focus', () => browser?.focus());
  register('close', () => browser?.destroy());
  async function capturePage(keyword?: string, explore = false) {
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
    const initial =
      sameDocument && navigation?.id === current.id ? navigation : undefined;
    let searchUrl: string | undefined;
    if (typeof keyword === 'string' && initial?.method === 'POST') {
      searchUrl = recordedFormSearch(
        initial.url,
        initial.body || '',
        initial.contentType || '',
        keyword.trim(),
      );
    }
    return {
      ...page,
      url: explore ? publicExploreUrl(url.href) : page.url,
      method:
        typeof keyword === 'string' && initial
          ? initial.method
          : sameDocument
            ? current.method
            : '',
      status: sameDocument ? current.status : 0,
      ...(searchUrl ? { searchUrl } : {}),
    };
  }
  register('capture', capturePage);
  register('capture-explore', () => capturePage(undefined, true));
  register(
    'start-search',
    async ({ address, keyword }: { address: string; keyword: string }) => {
      if (!keyword?.trim()) throw new Error('请填写搜索关键词');
      await openPage(address);
      if (response?.issue) throw new Error(response.issue);
      const contents = browser!.webContents;
      const initialId = response?.id;
      // Register before submission so even a fast local navigation is observed.
      let finish = () => {};
      const loaded = new Promise<boolean>((resolve) => {
        const done = () => {
          if (response?.id === initialId || contents.isLoadingMainFrame())
            return;
          finish();
          resolve(true);
        };
        const timeout = setTimeout(() => {
          finish();
          resolve(false);
        }, 8000);
        finish = () => {
          clearTimeout(timeout);
          contents.removeListener('did-stop-loading', done);
        };
        contents.on('did-stop-loading', done);
      });
      try {
        const submitted = await contents.executeJavaScriptInIsolatedWorld(
          1001,
          [
            {
              code:
                '(' +
                submitSearch.toString() +
                ')(' +
                JSON.stringify(keyword.trim()) +
                ')',
            },
          ],
        );
        if (!submitted || !(await loaded)) return null;
        return await capturePage(keyword.trim());
      } finally {
        finish();
      }
    },
  );
  register('knowledge', async () => {
    const root = app.isPackaged ? process.resourcesPath : app.getAppPath();
    const markdown = await readFile(join(root, 'docs', recordingKnowledgeName), 'utf8');
    return buildRecordingKnowledge(markdown);
  });
}
