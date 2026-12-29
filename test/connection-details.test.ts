import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromiumDetails } from '../src/main/debug/connection-details';
import { accessIssue } from '../src/shared/accessIssue';

test('连接详情只显示已知的握手信息，忽略不可用的耗时', () => {
  const data = chromiumDetails({
    protocol: 'h2',
    securityDetails: { protocol: 'TLS 1.3', issuer: 'issuer' },
    timing: { dnsStart: -1, dnsEnd: -1, sslStart: 2, sslEnd: 5 },
  });
  assert.equal(data.tls?.version, 'TLS 1.3');
  assert.equal(data.tls?.issuer, 'issuer');
  assert.equal(data.tls?.alpn, undefined);
  assert.deepEqual(data.spans, [['TLS 握手', 3]]);
  assert.equal(chromiumDetails({}).tls, undefined);
});

test('区分验证页、限流和正常 CDN 响应', () => {
  assert.equal(accessIssue(200, {'cf-ray': 'test'}), undefined);
  assert.match(accessIssue(200, {'cf-mitigated':'challenge'})!, /验证页/);
  assert.match(accessIssue(429, {'retry-after':'60'})!, /Retry-After 60/);
  assert.doesNotMatch(accessIssue(403, {})!, /Cloudflare/);
});
