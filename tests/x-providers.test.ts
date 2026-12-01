import { describe, expect, it } from 'vitest';
import {
  AuthError,
  OfficialXProvider,
  ProviderError,
  RateLimitError,
  ThirdPartyXProvider,
  createProviders,
  getXConnectorStatus,
} from '@agen-007/x-connectors';
import { TOKEN, mockFetch, searchResponse, tweets, users } from './fixtures/x-api.js';

const SECRET = 'test-bearer-secret';

describe('OfficialXProvider (mocked X API v2)', () => {
  it('maps recent search results into normalized posts and profiles', async () => {
    const { fn, calls } = mockFetch({
      '/tweets/search/recent': {
        body: searchResponse([tweets.launch, tweets.scam], [users.legit, users.scammer]),
      },
    });
    const provider = new OfficialXProvider(SECRET, 'https://api.x.test/2', fn);
    const batch = await provider.searchRecent({ query: '(launch) -is:retweet', maxResults: 500 });

    expect(batch.posts).toHaveLength(2);
    const [launch, scam] = batch.posts;
    expect(launch).toMatchObject({
      xPostId: '9001',
      authorXUserId: '1001',
      lang: 'en',
      url: 'https://x.com/novaprotocol/status/9001',
      metrics: { likes: 820, reposts: 140, replies: 66, quotes: 9, views: 51_000 },
    });
    expect(launch!.postedAt).toMatch(/Z$/);
    // 'qme' is an X pseudo-language; local detection is used instead.
    expect(scam!.lang).toBe('en');
    expect(scam!.metrics).toBeNull();
    expect(batch.profiles[0]).toMatchObject({
      username: 'novaprotocol',
      followers: 25_000,
      verified: true,
    });

    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get('max_results')).toBe('100');
    expect(url.searchParams.get('expansions')).toBe('author_id');
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(calls[0]!.url).not.toContain(SECRET);
  });

  it('reads rate-limit headers and raises RateLimitError on 429', async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const { fn } = mockFetch({
      '/tweets/search/recent': {
        status: 429,
        headers: { 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': String(reset) },
      },
    });
    const provider = new OfficialXProvider(SECRET, 'https://api.x.test/2', fn);
    const error = await provider
      .searchRecent({ query: 'x', maxResults: 10 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).resetAt.getTime()).toBe(reset * 1000);
  });

  it('raises AuthError on 401 and ProviderError on malformed payloads', async () => {
    const auth = new OfficialXProvider(
      SECRET,
      'https://api.x.test/2',
      mockFetch({ '/tweets': { status: 401 } }).fn,
    );
    await expect(auth.searchRecent({ query: 'x', maxResults: 10 })).rejects.toBeInstanceOf(
      AuthError,
    );

    const bad = new OfficialXProvider(
      SECRET,
      'https://api.x.test/2',
      mockFetch({ '/tweets': { body: { data: [{ id: 1 }] } } }).fn,
    );
    await expect(bad.searchRecent({ query: 'x', maxResults: 10 })).rejects.toBeInstanceOf(
      ProviderError,
    );
  });

  it('rejects over-long queries before calling the API', async () => {
    const { fn, calls } = mockFetch({});
    const provider = new OfficialXProvider(SECRET, 'https://api.x.test/2', fn);
    await expect(provider.searchRecent({ query: 'a'.repeat(600), maxResults: 10 })).rejects.toThrow(
      /512/,
    );
    expect(calls).toHaveLength(0);
  });

  it('returns null for unknown profiles and maps timelines', async () => {
    const { fn } = mockFetch({
      '/users/by/username/ghost': { body: { errors: [{ title: 'Not Found Error' }] } },
      '/users/by/username/novaprotocol': { body: { data: users.legit } },
      '/users/1001/tweets': { body: searchResponse([tweets.noise], [users.legit]) },
    });
    const provider = new OfficialXProvider(SECRET, 'https://api.x.test/2', fn);
    expect(await provider.getProfile('ghost')).toBeNull();
    expect((await provider.getProfile('novaprotocol'))?.postCount).toBe(2_400);
    expect((await provider.getUserPosts('1001', 1)).posts[0]?.xPostId).toBe('9003');
  });
});

describe('ThirdPartyXProvider (mocked contract)', () => {
  const profile = {
    xUserId: '1001',
    username: 'novaprotocol',
    displayName: 'Nova',
    followers: 10,
    accountCreatedAt: 1_600_000_000,
  };

  it('accepts responses matching the documented contract', async () => {
    const { fn, calls } = mockFetch({
      '/search': {
        body: {
          posts: [
            {
              xPostId: '1',
              authorXUserId: '1001',
              text: `launch ${TOKEN}`,
              postedAt: 1_700_000_000,
              lang: null,
            },
          ],
          profiles: [profile],
        },
      },
    });
    const provider = new ThirdPartyXProvider(
      'licensed-feed',
      'https://feed.test/v1/',
      'api-key',
      fn,
    );
    const batch = await provider.searchRecent({ query: 'launch', maxResults: 20 });
    expect(batch.posts[0]).toMatchObject({
      postedAt: '2023-11-14T22:13:20.000Z',
      url: 'https://x.com/novaprotocol/status/1',
    });
    expect(batch.profiles[0]?.accountCreatedAt).toBe('2020-09-13T12:26:40.000Z');
    expect(calls[0]!.url.startsWith('https://feed.test/v1/search?')).toBe(true);
    expect(calls[0]!.headers.authorization).toBe('Bearer api-key');
  });

  it('rejects responses that do not match the contract', async () => {
    const { fn } = mockFetch({ '/search': { body: { items: [] } }, '/users/x': { status: 404 } });
    const provider = new ThirdPartyXProvider('licensed-feed', 'https://feed.test', 'k', fn);
    await expect(provider.searchRecent({ query: 'q', maxResults: 5 })).rejects.toThrow(/kontrak/);
    expect(await provider.getProfile('x')).toBeNull();
  });
});

describe('provider factory', () => {
  const base = {
    bearerToken: null,
    apiBaseUrl: 'https://api.x.com/2',
    thirdParty: { name: 'feed', baseUrl: null, apiKey: null },
  };

  it('registers nothing without credentials and never claims live access', () => {
    expect(createProviders(base)).toHaveLength(0);
    expect(getXConnectorStatus(base)).toEqual({ configured: false, providers: [] });
  });

  it('orders the official API before third-party providers', () => {
    const providers = createProviders({
      ...base,
      bearerToken: 't',
      thirdParty: { name: 'feed', baseUrl: 'https://f.test', apiKey: 'k' },
    });
    expect(providers.map((p) => p.kind)).toEqual(['official', 'third_party']);
  });
});
