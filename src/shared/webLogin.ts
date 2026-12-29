export function isWebLogin(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (/^(?:https?:\/\/|\/|\.\.?\/)/i.test(url)) return true;
  return /^[\w-]+(?:[/?#.]|$)/.test(url) && !/[{};()\s]/.test(url);
}
