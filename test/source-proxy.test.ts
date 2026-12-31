import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {
  getProxy,
  validateProxy,
  parseRoute,
  configureProxy,
} from '../src/main/debug/source-proxy';
import { httpRequest } from '../src/main/debug/http-client';

test('代理地址校验与系统路由解析', () => {
  for (const address of ['http://127.0.0.1:10801', 'socks5://[::1]:10801']) {
    assert.equal(validateProxy({ mode: 'custom', address }).address, address);
  }
  for (const address of [
    '',
    'http://host:0',
    'socks5://host:65536',
    'http://user@host:80',
  ]) {
    assert.throws(() => validateProxy({ mode: 'custom', address }));
  }
  assert.equal(
    parseRoute('PROXY localhost:8080; DIRECT'),
    'http://localhost:8080',
  );
  assert.equal(parseRoute('SOCKS 127.0.0.1:9000'), 'socks4://127.0.0.1:9000');
  assert.equal(parseRoute('SOCKS4 localhost:8080'), 'socks4://localhost:8080');
  assert.equal(parseRoute('SOCKS5 localhost:8080'), 'socks5://localhost:8080');
  assert.equal(parseRoute('DIRECT'), '');
});

test('自定义代理和直连分别访问本地两个端口', async () => {
  const target = createServer((req, res) => res.end('direct'));
  const proxy = createServer((req, res) => res.end('proxy ' + req.url));
  const setting = getProxy();
  const previous = { ...setting };
  const calls: unknown[] = [];
  const ses = {
    setProxy: async (v: unknown) => {
      calls.push(v);
    },
  } as Electron.Session;
  const listen = (s: typeof target) =>
    new Promise<string>((resolve) =>
      s.listen(0, '127.0.0.1', () =>
        resolve(
          'http://127.0.0.1:' + (s.address() as import('net').AddressInfo).port,
        ),
      ),
    );
  try {
    const url = (await listen(target)) + '/test';
    setting.mode = 'custom';
    setting.address = await listen(proxy);
    await configureProxy(ses);
    assert.deepEqual(calls, [
      {
        mode: 'fixed_servers',
        proxyRules: setting.address,
        proxyBypassRules: '<-loopback>',
      },
    ]);
    assert.equal((await httpRequest({ url })).body, 'proxy ' + url);
    setting.mode = 'direct';
    assert.equal((await httpRequest({ url })).body, 'direct');
  } finally {
    Object.assign(setting, previous);
    target.close();
    proxy.close();
  }
});
