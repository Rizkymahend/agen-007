import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { analyzeCandidate, isProjectSignal } from '@agen-007/analyzer';
import { createMemoryRepositories } from '@agen-007/database';
import { DEFAULT_SCANNER_FILTERS, createLogger, type ScannerFilters } from '@agen-007/shared';
import {
  OfficialXProvider,
  ProviderRegistry,
  ThirdPartyXProvider,
  containsTerm,
  mapUser,
  type XProvider,
} from '@agen-007/x-connectors';
import { pruneOldLogs, recoverOnBoot } from '../apps/worker/src/scanner/recovery.js';
import { MAX_REQUESTS_PER_SCAN, newestPostId, runScan } from '../apps/worker/src/scanner/scan.js';
import { createScanScheduler } from '../apps/worker/src/scanner/scheduler.js';
import { NOW, mockFetch, searchResponse, tweets, users } from './fixtures/x-api.js';

const logger = createLogger('test', 'silent');
const filters = (o: Partial<ScannerFilters> = {}): ScannerFilters => ({
  ...DEFAULT_SCANNER_FILTERS,
  scannerEnabled: true,
  keywords: ['launch'],
  ...o,
});

describe('term matching', () => {
  it('matches on word boundaries only', () => {
    expect(containsTerm('pizza in america: yes', 'ca:')).toBe(false);
    expect(containsTerm('CA: 0xabc', 'ca:')).toBe(true);
    expect(containsTerm('we relaunched it', 'launch')).toBe(false);
    expect(containsTerm('Fair launch today!', 'launch')).toBe(true);
    expect(containsTerm('buy $NOVA now', '$nova')).toBe(true);
    expect(containsTerm('buy $NOVAX now', '$nova')).toBe(false);
    expect(containsTerm('anything', '  ')).toBe(false);
  });

  it('no longer counts "relaunched" or "america:" as launch signals', () => {
    const account = mapUser(users.legit);
    const post = {
      xPostId: '1',
      authorXUserId: '1001',
      text: 'We relaunched our blog in america: read it https://blog.example',
      lang: 'en',
      postedAt: new Date(NOW).toISOString(),
      metrics: null,
      url: '',
    };
    const a = analyzeCandidate({
      post,
      account,
      accountPosts: [],
      duplicateContentCount: 0,
      duplicateOf: null,
      sameTokenOtherAccounts: 0,
      now: NOW,
    });
    expect(a.dimensions.launchAnnouncement).toBe(0);
    // A link alone (no token address, no cashtag) is not a project candidate.
    expect(isProjectSignal(a)).toBe(false);
  });
});

describe('no fabricated data', () => {
  it('drops posts without a valid timestamp instead of using "now"', async () => {
    const broken = { ...tweets.launch, id: '9100', created_at: undefined };
    const { fn } = mockFetch({
      '/tweets/search/recent': { body: searchResponse([broken, tweets.noise], [users.legit]) },
    });
    const official = new OfficialXProvider('s', 'https://api.x.test/2', fn);
    const batch = await official.searchRecent({ query: 'x', maxResults: 10 });
    expect(batch.posts.map((p) => p.xPostId)).toEqual(['9003']);

    const tp = new ThirdPartyXProvider(
      'feed',
      'https://f.test',
      'k',
      mockFetch({
        '/search': {
          body: {
            posts: [{ xPostId: '1', authorXUserId: '1', text: 't', postedAt: 'garbage' }],
            profiles: [],
          },
        },
      }).fn,
    );
    expect((await tp.searchRecent({ query: 'q', maxResults: 5 })).posts).toEqual([]);
  });
});

describe('since_id cursors and quota use', () => {
  it('computes the newest snowflake id and ignores non-numeric ids', () => {
    const p = (xPostId: string) => ({ ...tweets, xPostId }) as never;
    expect(newestPostId([p('99'), p('1000'), p('120')])).toBe('1000');
    expect(newestPostId([p('abc')])).toBeNull();
    expect(newestPostId([])).toBeNull();
  });

  it('sends since_id on the next scan and records the provider on the session', async () => {
    const repos = createMemoryRepositories();
    const { fn, calls } = mockFetch({
      '/tweets/search/recent': { body: searchResponse([tweets.launch], [users.legit]) },
    });
    const registry = new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]);
    await repos.scanner.updateFilters(filters());
    const scan = () => runScan({ repos, registry, logger, trigger: 'schedule', now: () => NOW });

    const first = await scan();
    expect(first.provider).toBe('x-api-v2');
    expect(new URL(calls[0]!.url).searchParams.get('since_id')).toBeNull();
    await scan();
    expect(new URL(calls[1]!.url).searchParams.get('since_id')).toBe('9001');
  });

  it('reuses fresh stored profiles and uses timeline cursors for monitored accounts', async () => {
    const repos = createMemoryRepositories();
    const { fn, calls } = mockFetch({
      '/users/by/username/novaprotocol': { body: { data: users.legit } },
      '/users/1001/tweets': { body: searchResponse([tweets.launch], [users.legit]) },
    });
    const registry = new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]);
    await repos.scanner.updateFilters(
      filters({ keywords: [], monitoredAccounts: ['novaprotocol'] }),
    );
    const scan = () =>
      runScan({ repos, registry, logger, trigger: 'schedule', now: () => Date.now() });

    await scan();
    await scan();
    const lookups = calls.filter((c) => c.url.includes('/users/by/username/'));
    const timelines = calls.filter((c) => c.url.includes('/tweets'));
    expect(lookups).toHaveLength(1);
    expect(new URL(timelines[1]!.url).searchParams.get('since_id')).toBe('9001');
  });

  it('caps provider requests per scan and reports the remainder', async () => {
    const repos = createMemoryRepositories();
    const handles = Array.from({ length: 30 }, (_, i) => `acct${i}`);
    const { fn, calls } = mockFetch({ '/users/by/username/': { body: { errors: [{}] } } });
    const registry = new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]);
    await repos.scanner.updateFilters(filters({ keywords: [], monitoredAccounts: handles }));
    const session = await runScan({ repos, registry, logger, trigger: 'schedule', now: () => NOW });
    expect(calls).toHaveLength(MAX_REQUESTS_PER_SCAN);
    expect(session.error).toMatch(/Batas 25 request per scan/);
  });

  it('stops calling a provider once a response reports zero remaining quota', async () => {
    const repos = createMemoryRepositories();
    const reset = String(Math.floor(Date.now() / 1000) + 900);
    const { fn, calls } = mockFetch({
      '/tweets/search/recent': {
        body: searchResponse([tweets.noise], [users.legit]),
        headers: { 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': reset },
      },
      '/users/by/username/': { body: { data: users.legit } },
    });
    const registry = new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]);
    await repos.scanner.updateFilters(filters({ monitoredAccounts: ['someoneelse'] }));
    const session = await runScan({ repos, registry, logger, trigger: 'schedule', now: () => NOW });
    expect(calls).toHaveLength(1);
    expect(session.status).toBe('partial');
    expect(registry.snapshot()[0]?.status).toBe('rate_limited');
  });
});

describe('restart recovery', () => {
  const provider = { name: 'x-api-v2', kind: 'official' } as XProvider;

  it('fails sessions left running and restores an active rate-limit window', async () => {
    const repos = createMemoryRepositories();
    await repos.scanner.startSession({ provider: null, trigger: 'schedule' });
    const resetAt = new Date(Date.now() + 600_000).toISOString();
    await repos.x.upsertSource({
      name: 'x-api-v2',
      kind: 'official',
      status: 'rate_limited',
      lastError: 'Rate limit',
      lastCheckedAt: null,
      rateLimitResetAt: resetAt,
      requestsOk: 7,
      requestsFailed: 2,
    });
    const registry = new ProviderRegistry([provider]);

    const result = await recoverOnBoot(repos, registry, logger);
    expect(result).toEqual({ staleSessions: 1, restoredProviders: 1 });
    const [session] = await repos.scanner.listSessions(1);
    expect(session).toMatchObject({ status: 'failed' });
    expect(session?.finishedAt).not.toBeNull();
    expect(registry.available()).toHaveLength(0);
    expect(registry.snapshot()[0]).toMatchObject({ requestsOk: 7, rateLimitResetAt: resetAt });
  });

  it('clears an expired rate-limit window on restore', () => {
    const registry = new ProviderRegistry([provider]);
    registry.restore([
      {
        name: 'x-api-v2',
        status: 'rate_limited',
        lastError: null,
        lastCheckedAt: null,
        rateLimitResetAt: new Date(Date.now() - 1000).toISOString(),
        requestsOk: 0,
        requestsFailed: 0,
      },
    ]);
    expect(registry.snapshot()[0]?.status).toBe('up');
    expect(registry.available()).toHaveLength(1);
  });

  it('keeps booting when the database is unavailable', async () => {
    const repos = createMemoryRepositories();
    const broken = {
      ...repos,
      scanner: { ...repos.scanner, recoverStaleSessions: () => Promise.reject(new Error('db')) },
      x: { ...repos.x, listSources: () => Promise.reject(new Error('db')) },
    };
    expect(await recoverOnBoot(broken, new ProviderRegistry([provider]), logger)).toEqual({
      staleSessions: 0,
      restoredProviders: 0,
    });
  });

  it('prunes activity logs older than the retention window', async () => {
    const repos = createMemoryRepositories();
    await repos.logs.append({ level: 'info', source: 'worker', message: 'lama' });
    const future = Date.now() + 31 * 86_400_000;
    expect(await pruneOldLogs(repos, future)).toBe(1);
    expect((await repos.logs.list({ limit: 10, offset: 0 })).total).toBe(0);
  });
});

describe('scheduler reliability', () => {
  function deps(status: string) {
    let upserts = 0;
    const queue = {
      upsertJobScheduler: async () => {
        upserts += 1;
        await new Promise((r) => setTimeout(r, 5));
      },
      removeJobScheduler: async () => true,
      getJobScheduler: async () => undefined,
    } as unknown as Queue;
    const redis = { status, set: async () => 'OK' } as unknown as Redis;
    return { queue, redis, upserts: () => upserts };
  }

  it('coalesces overlapping syncs into one call', async () => {
    const repos = createMemoryRepositories();
    await repos.scanner.updateFilters(filters());
    const d = deps('ready');
    const registry = new ProviderRegistry([{ name: 'p', kind: 'official' } as XProvider]);
    const scheduler = createScanScheduler({ ...d, repos, registry, logger });
    await Promise.all([scheduler.sync(), scheduler.sync(), scheduler.sync()]);
    expect(d.upserts()).toBe(1);
  });

  it('skips syncing while Redis is down instead of queueing commands', async () => {
    const repos = createMemoryRepositories();
    await repos.scanner.updateFilters(filters());
    const d = deps('reconnecting');
    const registry = new ProviderRegistry([{ name: 'p', kind: 'official' } as XProvider]);
    await createScanScheduler({ ...d, repos, registry, logger }).sync();
    expect(d.upserts()).toBe(0);
  });
});
