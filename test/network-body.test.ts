import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import iconv from 'iconv-lite';
import { httpRequest } from '../src/main/debug/http-client';
import {
  decodeNetworkBody,
  observeWebView,
  setTrafficSink,
} from '../src/main/debug/traffic';
import type { Flow } from '../src/shared/traffic';

test('区分编码后的文本和二进制图片', () => {
  assert.equal(
    decodeNetworkBody(iconv.encode('第一章', 'gbk'), 'text/html; charset=gbk'),
    '第一章',
  );
  assert.equal(
    decodeNetworkBody(Buffer.from('你好'), 'application/json'),
    '你好',
  );
  assert.equal(
    decodeNetworkBody(Buffer.from([137, 80, 78, 71]), 'image/png'),
    undefined,
  );
});
test('自动导航前保留完整文档流，预加载 HTML 能解码', async () => {
  const rows = new Map<string, Flow>();
  setTrafficSink((p) => rows.set(p.id, { ...rows.get(p.id), ...p } as Flow));
  const network = Object.assign(new EventEmitter(), {
    sendCommand: async (cmd: string, params: any) => {
      if (cmd === 'Network.streamResourceContent')
        return { bufferedData: Buffer.from('首页').toString('base64') };
      if (params.requestId === 'first') throw Error('discarded');
      return {
        base64Encoded: true,
        body: Buffer.from('第二章').toString('base64'),
      };
    },
  });
  const end = observeWebView(network as unknown as Electron.Debugger, '阅读');
  try {
    for (const requestId of ['first', 'second']) {
      const emit = (key: string, obj: object) =>
        network.emit('message', {}, 'Network.' + key, { requestId, ...obj });
      emit('requestWillBeSent', {
        timestamp: 1,
        type: requestId === 'first' ? 'Document' : 'Other',
        request: {
          method: 'GET',
          url: 'https://example.org/' + requestId,
          headers: {},
        },
      });
      emit('responseReceived', {
        response: {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        },
      });
      emit('dataReceived', { data: Buffer.from('加载').toString('base64') });
      emit('loadingFinished', { timestamp: 2 });
    }
    await end();
    assert.deepEqual(
      [...rows.values()].map((r) => r.body),
      ['首页加载', '第二章'],
    );
  } finally {
    setTrafficSink(() => {});
  }
});
test('连接关闭后仍可查看每一跳的地址', async () => {
  const rows = new Map<string, Flow>();
  setTrafficSink((p) => rows.set(p.id, { ...rows.get(p.id), ...p } as Flow));
  const server = createServer((req, res) => {
    res.setHeader('Connection', 'close');
    if (req.url === '/') res.writeHead(302, { Location: '/test' });
    res.end('ok');
  });
  try {
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const addr = server.address() as import('net').AddressInfo;
    await httpRequest({ url: 'http://127.0.0.1:' + addr.port + '/' });
    assert.deepEqual(
      [...rows.values()].map((r) => [r.ip, r.port, r.status]),
      [
        ['127.0.0.1', addr.port, 302],
        ['127.0.0.1', addr.port, 200],
      ],
    );
  } finally {
    server.close();
    setTrafficSink(() => {});
  }
});
