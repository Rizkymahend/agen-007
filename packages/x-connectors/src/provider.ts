import type { ProviderKind, XPostData, XProfile } from '@agen-007/shared';

export interface SearchParams {
  query: string;
  maxResults: number;
  sinceId?: string;
}

export interface RateLimitInfo {
  remaining: number | null;
  resetAt: string | null;
}

export interface ProviderBatch {
  posts: XPostData[];
  profiles: XProfile[];
  rateLimit: RateLimitInfo | null;
}

/**
 * Common interface for every X data source. Implementations must only use
 * officially documented or contractually licensed endpoints - no scraping.
 */
export interface XProvider {
  readonly name: string;
  readonly kind: ProviderKind;
  searchRecent(params: SearchParams): Promise<ProviderBatch>;
  getProfile(username: string): Promise<XProfile | null>;
  getUserPosts(xUserId: string, maxResults: number, sinceId?: string): Promise<ProviderBatch>;
}

export type FetchFn = typeof fetch;

export class ProviderError extends Error {
  override name = 'ProviderError';
  constructor(
    readonly provider: string,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

export class RateLimitError extends ProviderError {
  override name = 'RateLimitError';
  constructor(
    provider: string,
    readonly resetAt: Date,
  ) {
    super(provider, `Rate limit tercapai, reset ${resetAt.toISOString()}`, 429);
  }
}

export class AuthError extends ProviderError {
  override name = 'AuthError';
}

export const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 15 * 60_000;

/** Reads rate-limit headers (`x-rate-limit-*` or `ratelimit-*`) into a normalized shape. */
export function readRateLimit(headers: Headers): RateLimitInfo | null {
  const remaining = headers.get('x-rate-limit-remaining') ?? headers.get('ratelimit-remaining');
  const reset = headers.get('x-rate-limit-reset') ?? headers.get('ratelimit-reset');
  if (remaining === null && reset === null) return null;
  const resetSeconds = reset === null ? NaN : Number(reset);
  // x-rate-limit-reset is an epoch timestamp; ratelimit-reset is seconds-from-now.
  const resetMs = Number.isFinite(resetSeconds)
    ? resetSeconds > 1e9
      ? resetSeconds * 1000
      : Date.now() + resetSeconds * 1000
    : null;
  return {
    remaining: remaining === null ? null : Number(remaining),
    resetAt: resetMs === null ? null : new Date(resetMs).toISOString(),
  };
}

/** Shared HTTP handling: timeout, status mapping and JSON parsing. */
export async function requestJson(
  provider: string,
  fetchFn: FetchFn,
  url: string,
  headers: Record<string, string>,
): Promise<{ body: unknown; rateLimit: RateLimitInfo | null; status: number }> {
  let response: Response;
  try {
    response = await fetchFn(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    throw new ProviderError(provider, `Gagal terhubung: ${(error as Error).message}`);
  }
  const rateLimit = readRateLimit(response.headers);
  if (response.status === 429) {
    const resetAt = rateLimit?.resetAt
      ? new Date(rateLimit.resetAt)
      : new Date(Date.now() + DEFAULT_RATE_LIMIT_BACKOFF_MS);
    throw new RateLimitError(provider, resetAt);
  }
  if (response.status === 401 || response.status === 403) {
    throw new AuthError(provider, 'Kredensial ditolak atau akses tidak diizinkan', response.status);
  }
  if (response.status === 404) return { body: null, rateLimit, status: 404 };
  if (!response.ok) {
    throw new ProviderError(provider, `HTTP ${response.status}`, response.status);
  }
  try {
    return { body: await response.json(), rateLimit, status: response.status };
  } catch {
    throw new ProviderError(provider, 'Respons bukan JSON valid', response.status);
  }
}
