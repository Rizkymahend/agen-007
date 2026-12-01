import { z } from 'zod';
import { AuthError, ProviderError, REQUEST_TIMEOUT_MS, type FetchFn } from './provider.js';

const PROVIDER = 'x-api-v2';
const tokenResponseSchema = z.object({
  token_type: z.string(),
  access_token: z.string().min(1),
});

/** Supplies a bearer token, either a fixed one or one obtained on demand. */
export type BearerSource = () => Promise<string>;

export const staticBearer =
  (token: string): BearerSource =>
  async () =>
    token;

/**
 * X "app-only" authentication (OAuth 2.0 client credentials): exchanges an API key + secret
 * for a bearer token at the official `/oauth2/token` endpoint and caches it. The token is
 * long-lived; it is fetched again only after an auth failure via `invalidate()`.
 */
export function appOnlyBearer(
  apiKey: string,
  apiSecret: string,
  tokenUrl = 'https://api.x.com/oauth2/token',
  fetchFn: FetchFn = fetch,
): BearerSource & { invalidate(): void } {
  let cached: Promise<string> | null = null;

  const request = async (): Promise<string> => {
    const basic = Buffer.from(
      `${encodeURIComponent(apiKey)}:${encodeURIComponent(apiSecret)}`,
    ).toString('base64');
    let response: Response;
    try {
      response = await fetchFn(tokenUrl, {
        method: 'POST',
        headers: {
          authorization: `Basic ${basic}`,
          'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new ProviderError(PROVIDER, `Gagal meminta bearer token: ${(error as Error).message}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new AuthError(PROVIDER, 'API key/secret X ditolak', response.status);
    }
    if (!response.ok) {
      throw new ProviderError(PROVIDER, `Token endpoint HTTP ${response.status}`, response.status);
    }
    const parsed = tokenResponseSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success || parsed.data.token_type.toLowerCase() !== 'bearer') {
      throw new ProviderError(PROVIDER, 'Respons token X tidak dikenali');
    }
    return parsed.data.access_token;
  };

  const source = (() => {
    cached ??= request().catch((error: unknown) => {
      cached = null; // never cache a failure
      throw error;
    });
    return cached;
  }) as BearerSource & { invalidate(): void };
  source.invalidate = () => {
    cached = null;
  };
  return source;
}
