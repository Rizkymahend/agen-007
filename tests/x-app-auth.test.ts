import { describe, expect, it } from 'vitest';
import {
  AuthError,
  OfficialXProvider,
  ProviderError,
  appOnlyBearer,
  createProviders,
} from '@agen-007/x-connectors';
import { mockFetch, users } from './fixtures/x-api.js';

const TOKEN_URL = 'https://api.x.test/oauth2/token';

describe('X app-only auth (key + secret -> bearer)', () => {
  it('exchanges credentials with HTTP Basic + client_credentials and caches the token', async () => {
    const { fn, calls } = mockFetch({
      '/oauth2/token': { body: { token_type: 'bearer', access_token: 'derived-token' } },
    });
    const source = appOnlyBearer('key 1', 'sec/ret', TOKEN_URL, fn);
    expect(await source()).toBe('derived-token');
    expect(await source()).toBe('derived-token');
    expect(calls).toHaveLength(1);
    const expected = Buffer.from(
      `${encodeURIComponent('key 1')}:${encodeURIComponent('sec/ret')}`,
    ).toString('base64');
    expect(calls[0]!.headers.authorization).toBe(`Basic ${expected}`);
  });

  it('rejects bad credentials and unexpected token types, without caching failures', async () => {
    let status = 403;
    const { fn, calls } = mockFetch({
      '/oauth2/token': () =>
        status === 403 ? { status: 403 } : { body: { token_type: 'mac', access_token: 'x' } },
    });
    const source = appOnlyBearer('k', 's', TOKEN_URL, fn);
    await expect(source()).rejects.toBeInstanceOf(AuthError);
    status = 200;
    await expect(source()).rejects.toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(2);
  });

  it('uses the derived token on API calls and re-exchanges after a 401', async () => {
    let tokens = 0;
    let rejectNext = true;
    const { fn, calls } = mockFetch({
      '/oauth2/token': () => ({ body: { token_type: 'bearer', access_token: `t${++tokens}` } }),
      '/users/by/username/': () => {
        if (rejectNext) {
          rejectNext = false;
          return { status: 401 };
        }
        return { body: { data: users.legit } };
      },
    });
    const provider = new OfficialXProvider(
      appOnlyBearer('k', 's', TOKEN_URL, fn),
      'https://api.x.test/2',
      fn,
    );
    await expect(provider.getProfile('novaprotocol')).rejects.toBeInstanceOf(AuthError);
    expect((await provider.getProfile('novaprotocol'))?.username).toBe('novaprotocol');
    const apiCalls = calls.filter((c) => c.url.includes('/users/'));
    expect(apiCalls.map((c) => c.headers.authorization)).toEqual(['Bearer t1', 'Bearer t2']);
  });

  it('prefers a configured bearer token and falls back to key + secret', () => {
    const base = {
      apiBaseUrl: 'https://api.x.com/2',
      thirdParty: { name: 'f', baseUrl: null, apiKey: null },
    };
    expect(
      createProviders({ ...base, bearerToken: null, apiKey: 'k', apiSecret: null }),
    ).toHaveLength(0);
    expect(
      createProviders({ ...base, bearerToken: null, apiKey: 'k', apiSecret: 's' }),
    ).toHaveLength(1);
    expect(
      createProviders({ ...base, bearerToken: 'b', apiKey: 'k', apiSecret: 's' }),
    ).toHaveLength(1);
  });
});
