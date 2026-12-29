import {sendTraffic,setTrafficSink} from './traffic';
import type {Update} from '../../shared/traffic';
import { spawnSync } from 'node:child_process';
import { resolveRoute } from './source-proxy';
import { readFileSync, writeFileSync } from 'node:fs';
import { app } from 'electron';
import { renderElectronWebView } from './electron-webview';

interface ScriptRequest {
  resolveOnly?: boolean;
  html: string | null;
  url: string | null;
  js: string | null;
  headers?: Record<string, string>;
}

// 同步书源脚本会阻塞主进程事件循环，页面加载由独立的 Electron 进程处理。
export async function runWebViewHelper() {
  app.on('window-all-closed', () => {});
  try {
    const request: ScriptRequest = JSON.parse(readFileSync(0, 'utf8'));
    if (request.resolveOnly && request.url) {
      const proxy = await resolveRoute(request.url);
      writeFileSync(1, JSON.stringify({ proxy }));
      app.exit(0);
      return;
    }
    const traffic: Update[] = [];
    let remaining = 8_000_000;
    setTrafficSink(event => {
      const bytes = Buffer.byteLength(JSON.stringify(event));
      if(bytes > remaining) {
        if (event.body !== undefined && remaining > 256) {
          traffic.push({id:event.id, note:'脚本子进程的网络记录超出缓冲区'});
          remaining -= 256;
        }
        return;
      }
      remaining -= bytes;
      traffic.push(event);
    });
    const result = await renderElectronWebView({
      sourceKey: 'script',
      url: request.url || 'about:blank',
      html: request.html || undefined,
      javaScript: request.js || undefined,
      headers: request.headers,
      delayTime: 500,
      timeout: 30000,
    });
    writeFileSync(1, JSON.stringify({ traffic, success: result.success, body: result.body, error: result.error }));
    app.exit(0);
  } catch {
    app.exit(1);
  }
}


export function webViewSync(
  html: string | null,
  url: string | null,
  js: string | null,
  headers?: Record<string, string>
): string {
  if (!html && !url) return '';
  const input = JSON.stringify({ html, url, js, headers });
  const result = runHelper(input);
  for (const event of result.traffic || []) sendTraffic(event);
  if (!result.success) throw new Error(result.error || 'WebView 未返回内容');
  return result.body || '';
}

export function resolveScriptProxy(url: string): string {
  // 主进程正等待同步脚本返回，使用现有的独立 Electron 进程解析系统代理。
  const result = runHelper(JSON.stringify({ resolveOnly: true, url }));
  if (typeof result.proxy !== 'string') throw Error('无法解析系统代理');
  return result.proxy;
}

function runHelper(input: string) {
  const child = spawnSync(process.execPath, process.defaultApp ? [app.getAppPath()] : [], {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 50000,
    maxBuffer: 24 * 1024 * 1024,
    env: { ...process.env, SOURCE_WEBVIEW_HELPER: '1' },
  });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error('Electron WebView 子进程加载失败');
  return JSON.parse(child.stdout);
}
