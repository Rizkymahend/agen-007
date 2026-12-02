import { readdirSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaRepositories, type Repositories } from '@agen-007/database';
import { DEFAULT_SCANNER_FILTERS, createLogger } from '@agen-007/shared';
import { OfficialXProvider, ProviderRegistry } from '@agen-007/x-connectors';
import { recoverOnBoot } from '../../apps/worker/src/scanner/recovery.js';
import { persistProviderHealth, runScan } from '../../apps/worker/src/scanner/scan.js';
import { NOW, mockFetch, searchResponse, tweets, users } from '../fixtures/x-api.js';
import { TEST_SCHEMA, integrationEnv, resetTestSchema } from './env.js';

const { databaseUrl } = integrationEnv();
const logger = createLogger('integration', 'silent');
let prisma: PrismaClient;
let repos: Repositories;

beforeAll(() => {
  prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  repos = createPrismaRepositories(databaseUrl);
});
afterAll(async () => {
  await repos.close();
  await prisma.$disconnect();
});
beforeEach(() => resetTestSchema(databaseUrl));

describe('schema and migrations (real Postgres)', () => {
  it('connects and has every migration on disk applied, none failed', async () => {
    expect(await repos.ping()).toBe(true);
    const rows = await prisma.$queryRawUnsafe<
      Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>
    >(
      `SELECT migration_name, finished_at, rolled_back_at FROM "${TEST_SCHEMA}"."_prisma_migrations" ORDER BY migration_name`,
    );
    const onDisk = readdirSync('prisma/migrations', { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    expect(onDisk.slice(0, 3)).toEqual(['0001_init', '0002_x_intelligence', '0003_scan_cursors']);
    expect(rows.map((r) => r.migration_name)).toEqual(onDisk);
    expect(rows.every((r) => r.finished_at !== null && r.rolled_back_at === null)).toBe(true);
  });

  it('created every table, including scan_cursors', async () => {
    const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = ${TEST_SCHEMA}`;
    expect(rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        'AgentSettings',
        'Wallet',
        'LogEntry',
        'Transaction',
        'x_sources',
        'x_accounts',
        'x_posts',
        'candidates',
        'candidate_reviews',
        'scan_sessions',
        'scanner_filters',
        'scan_cursors',
      ]),
    );
  });

  it('has the expected unique indexes and foreign keys', async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE schemaname = ${TEST_SCHEMA}`;
    expect(indexes.map((i) => i.indexname)).toEqual(
      expect.arrayContaining([
        'scan_cursors_pkey',
        'x_sources_name_key',
        'x_accounts_xUserId_key',
        'x_posts_xPostId_key',
        'x_posts_contentHash_idx',
        'candidates_postId_key',
        'Wallet_address_key',
      ]),
    );
    const fks = await prisma.$queryRaw<Array<{ conname: string }>>`
      SELECT c.conname FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = ${TEST_SCHEMA} AND c.contype = 'f'`;
    expect(fks.map((f) => f.conname)).toEqual(
      expect.arrayContaining([
        'x_posts_accountId_fkey',
        'candidates_postId_fkey',
        'candidate_reviews_candidateId_fkey',
      ]),
    );
  });
});

describe('Prisma repositories behave like the tested in-memory ones', () => {
  const search = {
    '/tweets/search/recent': {
      body: searchResponse(
        [tweets.launch, tweets.scam, tweets.noise],
        [users.legit, users.scammer],
      ),
    },
  };

  it('persists a full mocked scan: sessions, accounts, posts, candidates, cursors', async () => {
    const { fn, calls } = mockFetch(search);
    const registry = new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]);
    await repos.scanner.updateFilters({
      ...DEFAULT_SCANNER_FILTERS,
      scannerEnabled: true,
      keywords: ['launch'],
    });

    const first = await runScan({ repos, registry, logger, trigger: 'manual', now: () => NOW });
    expect(first).toMatchObject({
      status: 'completed',
      provider: 'x-api-v2',
      newPosts: 3,
      candidatesCreated: 2,
    });

    const second = await runScan({ repos, registry, logger, trigger: 'schedule', now: () => NOW });
    expect(second).toMatchObject({ newPosts: 0, duplicatePosts: 3, candidatesCreated: 0 });
    expect(new URL(calls[1]!.url).searchParams.get('since_id')).toBe('9003');

    const { items } = await repos.candidates.list({ limit: 10, offset: 0, sort: 'score' });
    const scam = (await repos.candidates.get(items[1]!.id))!;
    expect(scam.account.duplicateOfId).not.toBeNull();
    expect(scam.source).toMatchObject({ provider: 'x-api-v2', providerKind: 'official' });
    expect(
      (await repos.candidates.list({ limit: 10, offset: 0, sort: 'newest', q: 'nova' })).total,
    ).toBe(2);
  });

  it('finds look-alike handles with the SQL regex shortlist (separators and digits)', async () => {
    await repos.x.upsertSource({
      name: 'x-api-v2',
      kind: 'official',
      status: 'up',
      lastError: null,
      lastCheckedAt: null,
      rateLimitResetAt: null,
      requestsOk: 0,
      requestsFailed: 0,
    });
    const base = {
      description: '',
      followers: 1,
      following: 1,
      postCount: 1,
      accountCreatedAt: null,
      verified: false,
      profileUrl: 'x',
    };
    await repos.x.upsertAccount(
      { ...base, xUserId: '1', username: '_n0va_protocol', displayName: 'Original' },
      'x-api-v2',
    );
    await repos.x.upsertAccount(
      { ...base, xUserId: '2', username: 'unrelated', displayName: 'Other' },
      'x-api-v2',
    );
    const found = await repos.x.findDedupeCandidates({
      ...base,
      xUserId: '3',
      username: 'novaprotocol',
      displayName: 'Copy',
    });
    expect(found.map((a) => a.username)).toEqual(['_n0va_protocol']);
  });

  it('recovers stale running sessions and restores rate-limit windows after restart', async () => {
    await repos.scanner.startSession({ provider: null, trigger: 'schedule' });
    const before = new ProviderRegistry([{ name: 'x-api-v2', kind: 'official' } as never]);
    before.markExhausted('x-api-v2', new Date(Date.now() + 600_000));
    await persistProviderHealth({ repos, registry: before });

    const after = new ProviderRegistry([{ name: 'x-api-v2', kind: 'official' } as never]);
    expect(await recoverOnBoot(repos, after, logger)).toEqual({
      staleSessions: 1,
      restoredProviders: 1,
    });
    expect(after.available()).toHaveLength(0);
    expect((await repos.scanner.listSessions(1))[0]?.status).toBe('failed');
  });

  it('prunes old log entries', async () => {
    await repos.logs.append({ level: 'info', source: 'worker', message: 'lama' });
    expect(await repos.logs.prune(new Date(Date.now() + 1000))).toBe(1);
  });
});
