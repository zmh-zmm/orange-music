const ALLOWED_ASSET_PREFIXES = ['/samples/', '/scores/', '/covers/', '/hero/'] as const;

export function isSafeLocalAssetUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//')) return false;
  if (/^https?:/i.test(trimmed)) {
    if (typeof window === 'undefined' || !window.location?.origin) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.origin !== window.location.origin) return false;
      if (parsed.pathname.includes('..')) return false;
      return ALLOWED_ASSET_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix));
    } catch {
      return false;
    }
  }
  if (trimmed.includes('..')) return false;
  const pathname = trimmed.split('?')[0].split('#')[0];
  return ALLOWED_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
