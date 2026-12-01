import { describe, expect, it } from 'vitest';
import { createMemoryRepositories } from '@agen-007/database';
import { DEFAULT_SCANNER_FILTERS, createLogger, type ScannerFilters } from '@agen-007/shared';
import { OfficialXProvider, ProviderRegistry, mapUser } from '@agen-007/x-connectors';
import { buildSearchQuery, evaluateFilters } from '../apps/worker/src/scanner/filters.js';
import { runScan } from '../apps/worker/src/scanner/scan.js';
import { NOW, mockFetch, searchResponse, tweets, users } from './fixtures/x-api.js';

const logger = createLogger('test', 'silent');
const filters = (o: Partial<ScannerFilters> = {}): ScannerFilters => ({
  ...DEFAULT_SCANNER_FILTERS,
  scannerEnabled: true,
  keywords: ['launch'],
  ...o,
});

function setup(fetchRoutes: Parameters<typeof mockFetch>[0]) {
  const repos = createMemoryRepositories();
  const { fn, calls } = mockFetch(fetchRoutes);
  const registry = new ProviderRegistry([
    new OfficialXProvider('secret', 'https://api.x.test/2', fn),
  ]);
  const scan = (trigger: 'schedule' | 'manual' = 'schedule') =>
    runScan({ repos, registry, logger, trigger, now: () => NOW });
  return { repos, scan, calls, registry };
}

describe('buildSearchQuery', () => {
  it('combines keywords, exclusions, retweet filter and a single language', () => {
    const q = buildSearchQuery(
      filters({
        keywords: ['launch', 'fair launch'],
        excludedKeywords: ['giveaway'],
        languages: ['en'],
      }),
    );
    expect(q).toBe('(launch OR "fair launch") -giveaway -is:retweet lang:en');
    expect(buildSearchQuery(filters({ keywords: [] }))).toBeNull();
  });

  it('stays within the 512 character limit by dropping trailing terms', () => {
    const many = Array.from({ length: 50 }, (_, i) => `keyword${i}abcdefgh`);
    const q = buildSearchQuery(filters({ keywords: many, excludedKeywords: many }))!;
    expect(q.length).toBeLessThanOrEqual(512);
    expect(q).toContain('keyword0abcdefgh');
  });
});

describe('evaluateFilters', () => {
  const account = mapUser(users.legit);
  const post = {
    xPostId: '1',
    authorXUserId: '1001',
    text: 'Fair launch today',
    lang: 'en',
    postedAt: '',
    metrics: null,
    url: '',
  };
  const ctx = { fromMonitoredAccount: false, now: NOW };

  it('applies every user filter', () => {
    expect(evaluateFilters(post, account, filters(), ctx)).toEqual({ pass: true });
    const cases: Array<[Partial<ScannerFilters>, string]> = [
      [{ excludedAccounts: ['novaprotocol'] }, 'excluded_account'],
      [{ excludedKeywords: ['fair'] }, 'excluded_keyword'],
      [{ keywords: ['presale'] }, 'no_keyword_match'],
      [{ minFollowers: 30_000 }, 'followers_below_min'],
      [{ maxFollowers: 1_000 }, 'followers_above_max'],
      [{ minAccountAgeDays: 1_000 }, 'account_too_new'],
      [{ minPosts: 5_000 }, 'too_few_posts'],
      [{ languages: ['id'] }, 'language'],
    ];
    for (const [patch, reason] of cases) {
      expect(evaluateFilters(post, account, filters(patch), ctx)).toEqual({ pass: false, reason });
    }
  });

  it('rejects unknown metrics instead of assuming they pass, and lets monitored accounts skip keywords', () => {
    expect(
      evaluateFilters(post, { ...account, followers: null }, filters({ minFollowers: 1 }), ctx),
    ).toEqual({ pass: false, reason: 'unknown_metric' });
    expect(
      evaluateFilters(post, account, filters({ keywords: ['presale'] }), {
        ...ctx,
        fromMonitoredAccount: true,
      }),
    ).toEqual({ pass: true });
  });
});

describe('runScan', () => {
  const searchOk = {
    '/tweets/search/recent': {
      body: searchResponse(
        [tweets.launch, tweets.scam, tweets.noise],
        [users.legit, users.scammer],
      ),
    },
  };

  it('skips cleanly without providers or targets', async () => {
    const repos = createMemoryRepositories();
    const none = await runScan({
      repos,
      registry: new ProviderRegistry([]),
      logger,
      trigger: 'schedule',
    });
    expect(none).toMatchObject({
      status: 'skipped',
      error: 'Tidak ada provider X yang dikonfigurasi',
    });

    const { repos: r2, scan } = setup(searchOk);
    await r2.scanner.updateFilters(filters({ keywords: [] }));
    expect((await scan()).error).toMatch(/kata kunci/);
  });

  it('ingests, dedupes accounts, scores and stores candidates with source attribution', async () => {
    const { repos, scan } = setup(searchOk);
    await repos.scanner.updateFilters(filters());
    const session = await scan('manual');

    expect(session).toMatchObject({
      status: 'completed',
      trigger: 'manual',
      postsFetched: 3,
      newPosts: 3,
      accountsSeen: 2,
      candidatesCreated: 2,
    });
    const { items } = await repos.candidates.list({ limit: 10, offset: 0, sort: 'score' });
    expect(items.map((c) => c.accountUsername)).toEqual(['novaprotocol', 'nova_pr0tocol']);
    expect(items[1]!.riskLevel).toBe('critical');

    const detail = (await repos.candidates.get(items[1]!.id))!;
    expect(detail.account.duplicateOfId).not.toBeNull();
    expect(detail.analysis.indicators.map((i) => i.code)).toContain('impersonation');
    expect(detail.source).toMatchObject({
      provider: 'x-api-v2',
      providerKind: 'official',
      url: 'https://x.com/nova_pr0tocol/status/9002',
    });
    expect(detail.analysis.actionable).toBe(false);

    const [source] = await repos.x.listSources();
    expect(source).toMatchObject({ name: 'x-api-v2', status: 'up', requestsOk: 1 });
  });

  it('treats re-seen posts as duplicates on the next scan', async () => {
    const { repos, scan } = setup(searchOk);
    await repos.scanner.updateFilters(filters());
    await scan();
    const second = await scan();
    expect(second).toMatchObject({ newPosts: 0, duplicatePosts: 3, candidatesCreated: 0 });
    expect(await repos.candidates.count()).toBe(2);
  });

  it('records rate limits as a failed session and provider state', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 900);
    const { repos, scan } = setup({
      '/tweets/search/recent': { status: 429, headers: { 'x-rate-limit-reset': reset } },
    });
    await repos.scanner.updateFilters(filters());
    const session = await scan();
    expect(session.status).toBe('failed');
    expect(session.error).toMatch(/Rate limit/);
    const [source] = await repos.x.listSources();
    expect(source?.status).toBe('rate_limited');
    expect(source?.rateLimitResetAt).not.toBeNull();
  });

  it('monitors accounts and reports partial results when some lookups fail', async () => {
    const { repos, scan } = setup({
      '/users/by/username/novaprotocol': { body: { data: users.legit } },
      '/users/by/username/ghost': { body: { errors: [{ title: 'Not Found' }] } },
      '/users/1001/tweets': { body: searchResponse([tweets.launch], [users.legit]) },
    });
    await repos.scanner.updateFilters(
      filters({ keywords: [], monitoredAccounts: ['novaprotocol', 'ghost'] }),
    );
    const session = await scan();
    expect(session).toMatchObject({ status: 'partial', candidatesCreated: 1 });
    expect(session.error).toMatch(/@ghost: tidak ditemukan/);
  });
});
