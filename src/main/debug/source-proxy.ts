import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Session } from 'electron';

type Setting = { mode: 'direct' | 'system' | 'custom'; address: string };
let current: Setting | undefined;
const file = () =>
  join(require('electron').app.getPath('userData'), 'source-proxy.json');

export function validateProxy({ mode, address }: Setting): Setting {
  if (!['direct', 'system', 'custom'].includes(mode))
    throw Error('代理模式无效');
  address = address.trim();
  if (mode === 'custom' || address) {
    if (
      !/^(http|socks5):\/\/(\[[\da-f:]+\]|[\w.-]+):\d+\/?$/i.test(address) ||
      !Number(address.replace(/\/$/, '').split(':').pop())
    )
      throw Error('请填写 http://主机:端口 或 socks5://主机:端口');
    const u = new URL(address);
    address = u.protocol + '//' + u.hostname + ':' + (u.port || '80');
  }
  return { mode, address };
}
export function getProxy(): Setting {
  if (!current) {
    current =
      process.versions.electron && existsSync(file())
        ? validateProxy(JSON.parse(readFileSync(file(), 'utf8')))
        : { mode: 'system', address: '' };
  }
  return current;
}
export function saveProxy(value: Setting) {
  const next = validateProxy(value);
  writeFileSync(file(), JSON.stringify(next));
  current = next;
  return next;
}

const sessions = new WeakMap<
  Session,
  { setting: Setting; ready: Promise<void> }
>();
export async function configureProxy(s: Session) {
  const setting = getProxy();
  const last = sessions.get(s);
  if (last?.setting === setting) return last.ready;
  const ready = (async () => {
    await last?.ready.catch(() => {});
    await s.setProxy(
      setting.mode === 'custom'
        ? {
            mode: 'fixed_servers',
            proxyRules: setting.address,
            proxyBypassRules: '<-loopback>',
          }
        : { mode: setting.mode },
    );
    if (last) await s.closeAllConnections();
  })();
  sessions.set(s, { setting, ready });
  try {
    await ready;
  } catch (e) {
    if (sessions.get(s)?.ready === ready) sessions.delete(s);
    throw e;
  }
}

export function parseRoute(result: string) {
  const [kind, host] = result.split(';')[0].trim().split(/\s+/);
  if (kind === 'DIRECT') return '';
  const scheme = (
    {
      PROXY: 'http',
      HTTPS: 'https',
      // Chromium serializes SOCKS4 routes using the legacy PAC name SOCKS.
      SOCKS: 'socks4',
      SOCKS4: 'socks4',
      SOCKS5: 'socks5',
    } as Record<
      string,
      string
    >
  )[kind];
  if (!scheme || !host) throw Error('不支持的系统代理 ' + kind);
  return scheme + '://' + host;
}
export async function resolveRoute(url: string): Promise<string> {
  const setting = getProxy();
  if (setting.mode === 'custom') return setting.address;
  if (setting.mode === 'direct' || !process.versions.electron) return '';
  const s: Session = require('electron').session.fromPartition(
    'source-system-proxy',
  );
  await configureProxy(s);
  return parseRoute(await s.resolveProxy(url));
}
