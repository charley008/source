import type { Fields } from './traffic';

export function accessIssue(
  status: number,
  headers: Fields,
): string | undefined {
  const challenge =
    headers['cf-mitigated']?.trim().toLowerCase() === 'challenge';
  if (!challenge && status !== 403 && status !== 429) return;
  const reason = challenge
    ? 'Cloudflare 验证页，未收到目标内容'
    : status === 429
      ? '请求受限，请暂停测试'
      : '服务器拒绝访问，无法仅凭状态码判断原因';
  return [
    'HTTP ' + status,
    reason,
    headers['cf-ray'] && 'Ray ID ' + headers['cf-ray'],
    headers['retry-after'] && 'Retry-After ' + headers['retry-after'],
  ]
    .filter(Boolean)
    .join(' · ');
}
