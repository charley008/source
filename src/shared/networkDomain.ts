import { getDomain } from 'tldts';

function host(value: string) {
  try {
    const url = new URL(
      value.includes('://') ? value : 'https://' + value.replace(/^\/\//, ''),
    );
    return /^https?:$/.test(url.protocol)
      ? url.hostname.replace(/\.$/, '')
      : '';
  } catch {
    return '';
  }
}

export function sourceDomain(value?: string) {
  if (typeof value !== 'string') return '';
  const name = host(value || '');
  return getDomain(name, { allowPrivateDomains: true }) || name;
}

export function matchesDomain(url: string, domain: string) {
  if (!domain) return true;
  const name = host(url);
  return name === domain || name.endsWith('.' + domain);
}
