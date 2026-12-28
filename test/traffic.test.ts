import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { observeWebView, setTrafficSink } from '../src/main/debug/traffic';
import { report } from '../src/shared/trafficReport';
import type { Flow } from '../src/shared/traffic';

test('Network associates redirects, early headers and failed requests, preserving raw assistant input', async () => {
  const rows = new Map<string, Flow>();
  setTrafficSink((p) => rows.set(p.id, { ...rows.get(p.id), ...p } as Flow));
  const body = 'a'.repeat(530000) + '\nEND';
  const network = Object.assign(new EventEmitter(), {
    sendCommand: async () => ({ body }),
  });
  const end = observeWebView(network as unknown as Electron.Debugger, '测试');
  const emit = (name: string, e: object) =>
    network.emit('message', {}, 'Network.' + name, { requestId: 'a', ...e });
  const request = { method: 'GET', url: 'https://example.org/', headers: {} };
  try {
    emit('requestWillBeSentExtraInfo', { headers: { Cookie: 'a=1' } });
    emit('requestWillBeSent', { timestamp: 1, request, type: 'Document' });
    emit('requestWillBeSent', {
      timestamp: 2,
      request: { ...request, url: request.url + 'next?token=abc' },
      redirectResponse: { status: 302, headers: { location: '/next' } },
    });
    emit('requestWillBeSentExtraInfo', {
      headers: { Cookie: 'a=2', Authorization: 'Bearer abc' },
    });
    emit('responseReceived', {
      response: { status: 403, headers: { 'Set-Cookie': 'b=2' } },
    });
    emit('loadingFinished', { timestamp: 3, encodedDataLength: 12 });
    emit('requestWillBeSent', { requestId: 'b', timestamp: 4, request });
    emit('loadingFailed', {
      requestId: 'b',
      timestamp: 5,
      errorText: 'net::ERR_FAILED',
    });
    await end();
    const [first, second, last] = [...rows.values()];
    assert.equal(first.status, 302);
    assert.equal(first.request.cookie, 'a=1');
    assert.equal(second.status, 403);
    assert.equal(second.ms, 1000);
    assert.equal(last.error, 'net::ERR_FAILED');
    const data = report(second);
    for (const part of ['a=2', 'Bearer abc', 'b=2', 'token=abc', body])
      assert.ok(data.includes(part));
    assert.ok(!data.includes('a=1'));
  } finally {
    setTrafficSink(() => {});
  }
});
