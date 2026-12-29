import type { Fields } from './traffic';

export function accessIssue(
  status: number,
  headers: Fields,
  body?: string,
): string | undefined {
  const header = (name: string) =>
    headers[name] ??
    headers[Object.keys(headers).find((k) => k.toLowerCase() === name) || ''];
  // A Loading title alone is common on normal pages.
  const html = status === 200 && body ? body.slice(0, 32768) : '';
  const scriptPage =
    /<title[^>]*>\s*Loading(?:\.{3}|…)?\s*<\/title>/i.test(html) &&
    /<script\b/i.test(html) &&
    /navigator\.webdriver/i.test(html) &&
    /Access denied/i.test(html);
  const challenge =
    header('cf-mitigated')?.trim().toLowerCase() === 'challenge';
  const marker =
    status === 200 ? header('x-challenge')?.trim().toLowerCase() : '';
  const script = scriptPage || marker === 'cn-js' || marker === 'javascript';
  if (
    !challenge &&
    !script &&
    marker !== 'captcha' &&
    status !== 403 &&
    status !== 429
  )
    return;
  const reason =
    marker === 'captcha'
      ? '需要人工验证，已停止测试'
      : script
        ? '网站返回了脚本验证页，未取得书源内容'
        : challenge
          ? 'Cloudflare 验证页，未收到目标内容'
          : status === 429
            ? '请求受限，请暂停测试'
            : '服务器拒绝访问，无法仅凭状态码判断原因';
  return [
    'HTTP ' + status,
    reason,
    header('cf-ray') && 'Ray ID ' + header('cf-ray'),
    header('retry-after') && 'Retry-After ' + header('retry-after'),
  ]
    .filter(Boolean)
    .join(' · ');
}
