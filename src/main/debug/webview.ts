import {sendTraffic,setTrafficSink} from './traffic';
import type {Update} from '../../shared/traffic';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { app } from 'electron';
import { renderElectronWebView } from './electron-webview';

interface ScriptRequest {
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

const cache = new Map<string, { body: string; expires: number }>();

export function webViewSyncCached(
  html: string | null,
  url: string | null,
  js: string | null,
  headers?: Record<string, string>
): string {
  if (!html && !url) return '';
  const input = JSON.stringify({ html, url, js, headers });
  const key = createHash('sha256').update(input).digest('hex');
  const previous = cache.get(key);
  if (previous && previous.expires > Date.now()) return previous.body;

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
  const result = JSON.parse(child.stdout);
  for (const event of result.traffic || []) sendTraffic(event);
  if (!result.success) throw new Error(result.error || 'WebView 未返回内容');
  const body = result.body || '';
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(key, { body, expires: Date.now() + 60000 });
  return body;
}
