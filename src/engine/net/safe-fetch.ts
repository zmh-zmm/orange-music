import { isSafeLocalAssetUrl } from '../../config/asset-url';

export type SafeFetchErrorCode =
  | 'unsafe-url'
  | 'timeout'
  | 'http-error'
  | 'invalid-content'
  | 'network';

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;
  readonly status?: number;

  constructor(code: SafeFetchErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'SafeFetchError';
    this.code = code;
    this.status = status;
  }
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  rejectHtml?: boolean;
  signal?: AbortSignal;
  allowExternalUrl?: boolean;
}

function looksLikeHtmlBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength === 0) return false;
  const sampleBytes = new Uint8Array(buf, 0, Math.min(96, buf.byteLength));
  let head = '';
  for (let i = 0; i < sampleBytes.length; i++) {
    head += String.fromCharCode(sampleBytes[i]);
  }
  const normalized = head.trimStart().toLowerCase();
  return (
    normalized.startsWith('<!doctype html') ||
    normalized.startsWith('<!doctype') ||
    normalized.startsWith('<html') ||
    normalized.startsWith('<head')
  );
}

/**
 * 统一安全二进制 Fetch：
 * - 校验同源安全路径白名单
 * - 内置 AbortController 超时中止（默认 10s）并联动外部 AbortSignal
 * - 拒绝非 2xx 响应及 SPA 回退注入的 text/html 页面，防止伪装成音频/MXL 污染缓存或崩溃解码器
 */
export async function safeFetchArrayBuffer(
  url: string,
  options: SafeFetchOptions = {}
): Promise<ArrayBuffer> {
  if (!options.allowExternalUrl && !isSafeLocalAssetUrl(url)) {
    throw new SafeFetchError('unsafe-url', `Unsafe local asset path: ${url}`);
  }
  if (typeof fetch !== 'function') {
    throw new SafeFetchError('network', 'Fetch API is unavailable in this environment');
  }

  const timeoutMs = options.timeoutMs ?? 10_000;
  const rejectHtml = options.rejectHtml !== false;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timerId =
    timeoutMs > 0
      ? globalThis.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new SafeFetchError('http-error', `HTTP ${res.status} for ${url}`, res.status);
    }

    const contentType = res.headers?.get?.('content-type')?.toLowerCase() ?? '';
    if (rejectHtml && contentType.includes('text/html')) {
      throw new SafeFetchError(
        'invalid-content',
        `Unexpected text/html response for binary asset: ${url}`,
        res.status
      );
    }

    const buffer = await res.arrayBuffer();
    if (rejectHtml && looksLikeHtmlBuffer(buffer)) {
      throw new SafeFetchError(
        'invalid-content',
        `HTML payload detected in binary response: ${url}`,
        res.status
      );
    }

    return buffer;
  } catch (err) {
    if (err instanceof SafeFetchError) {
      throw err;
    }
    if (timedOut) {
      throw new SafeFetchError('timeout', `Request timed out after ${timeoutMs}ms: ${url}`);
    }
    throw new SafeFetchError(
      'network',
      err instanceof Error ? err.message : `Network error while loading ${url}`
    );
  } finally {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
    }
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
