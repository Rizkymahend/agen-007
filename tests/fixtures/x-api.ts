// Mocked responses shaped like the documented X API v2 payloads. No live calls are made.
export const DAY_MS = 86_400_000;
export const NOW = Date.parse('2026-12-02T12:00:00Z');
export const TOKEN = '0x52908400098527886e0f7030069857d2e4169ee7';

export const users = {
  legit: {
    id: '1001',
    name: 'Nova Protocol',
    username: 'novaprotocol',
    created_at: new Date(NOW - 800 * DAY_MS).toISOString(),
    description: 'Building onchain tools. Docs: https://nova.example',
    verified: true,
    public_metrics: { followers_count: 25_000, following_count: 300, tweet_count: 2_400 },
  },
  scammer: {
    id: '2002',
    name: 'Nova Protocol',
    username: 'nova_pr0tocol',
    created_at: new Date(NOW - 2 * DAY_MS).toISOString(),
    description: '',
    verified: false,
    public_metrics: { followers_count: 40, following_count: 2_000, tweet_count: 6 },
  },
};

export const tweets = {
  launch: {
    id: '9001',
    author_id: '1001',
    text: `$NOVA fair launch is now live. Contract address: ${TOKEN} https://nova.example`,
    created_at: new Date(NOW - 3_600_000).toISOString(),
    lang: 'en',
    public_metrics: {
      like_count: 820,
      retweet_count: 140,
      reply_count: 66,
      quote_count: 9,
      impression_count: 51_000,
    },
  },
  scam: {
    id: '9002',
    author_id: '2002',
    text: `$NOVA launch! guaranteed 100x, connect wallet and claim now ${TOKEN}`,
    created_at: new Date(NOW - 1_800_000).toISOString(),
    lang: 'qme',
  },
  noise: {
    id: '9003',
    author_id: '1001',
    text: 'gm everyone, have a great weekend',
    created_at: new Date(NOW - 7_200_000).toISOString(),
    lang: 'en',
  },
};

export const searchResponse = (data: object[], includeUsers: object[]) => ({
  data,
  includes: { users: includeUsers },
  meta: { result_count: data.length },
});

type Route = { status?: number; body?: unknown; headers?: Record<string, string> };

/** Minimal fetch double: matches the first route whose key is contained in the URL. */
export function mockFetch(routes: Record<string, Route | (() => Route)>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response('not mocked', { status: 500 });
    const raw = routes[key]!;
    const route = typeof raw === 'function' ? raw() : raw;
    return new Response(route.body === undefined ? '' : JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { 'content-type': 'application/json', ...route.headers },
    });
  }) as typeof fetch;
  return { fn, calls };
}
