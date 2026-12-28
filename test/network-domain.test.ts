import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesDomain, sourceDomain } from '../src/shared/networkDomain';

test('主域名过滤按主机名匹配，不匹配第三方网址中的参数', () => {
  const domain = sourceDomain('https://m.ixdzs8.com/read/');
  assert.equal(domain, 'ixdzs8.com');
  assert.ok(matchesDomain('https://ixdzs8.com', domain));
  assert.ok(matchesDomain('https://API.ixdzs8.com:8443/', domain));
  assert.ok(!matchesDomain('https://stats.example/?ref=ixdzs8.com', domain));
  assert.ok(!matchesDomain('https://otherixdzs8.com', domain));
  assert.ok(!matchesDomain('https://img22.ixdzs.com/', domain));
});
test('多级后缀、托管域名、本地地址和空书源', () => {
  assert.equal(sourceDomain('a.b.site.com.cn'), 'site.com.cn');
  assert.equal(sourceDomain('https://www.site.co.uk'), 'site.co.uk');
  assert.equal(sourceDomain('https://blog.github.io'), 'blog.github.io');
  assert.equal(sourceDomain('http://127.0.0.1:8080'), '127.0.0.1');
  assert.equal(sourceDomain('http://localhost:9090'), 'localhost');
  assert.ok(matchesDomain('https://example.org/', sourceDomain('')));
});
