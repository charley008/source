import { CookieJar } from 'tough-cookie';

const sessions = new Map<string, CookieJar>();

// The debugger is recreated between stages. Keep only session-scoped jars in memory.
export function sourceCookies(key: string) {
  const jar = sessions.get(key) ?? new CookieJar();
  sessions.delete(key);
  sessions.set(key, jar);
  if (sessions.size > 256) sessions.delete(sessions.keys().next().value!);
  return jar;
}

export function rememberCookies(
  jar: CookieJar | undefined,
  url: string,
  values: unknown,
) {
  if (!jar || !values) return;
  for (const line of Array.isArray(values) ? values : [values]) {
    if (typeof line === 'string')
      jar.setCookieSync(line, url, { ignoreError: true });
  }
}
