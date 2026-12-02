import { createHash } from 'node:crypto';
import { analyzeCandidate, isProjectSignal } from '@agen-007/analyzer';
import type { Repositories, SessionResult } from '@agen-007/database';
import type {
  CandidateAnalysis,
  Logger,
  ScanSessionRecord,
  ScannerFilters,
  XPostData,
  XProfile,
} from '@agen-007/shared';
import {
  NoProviderAvailableError,
  contentHash,
  extractEntities,
  findDuplicateAccount,
  type ProviderBatch,
  type ProviderRegistry,
  type XProvider,
} from '@agen-007/x-connectors';
import { buildSearchQuery, evaluateFilters } from './filters.js';

export const SEARCH_PAGE_SIZE = 50;
export const TIMELINE_PAGE_SIZE = 20;
/** Hard cap on provider requests per scan so a long account list cannot drain the quota. */
export const MAX_REQUESTS_PER_SCAN = 25;
/** Stored profiles younger than this are reused instead of spending a lookup request. */
export const PROFILE_REFRESH_MS = 6 * 3_600_000;
const HISTORY_SAMPLE = 50;
const ROTATION_SLOT_MS = 60_000;

export interface ScanDeps {
  repos: Repositories;
  registry: ProviderRegistry;
  logger: Logger;
  trigger: 'schedule' | 'manual';
  now?: () => number;
  /** Called for each newly created candidate (e.g. to queue AI analysis). Errors are logged, not fatal. */
  onCandidateCreated?: (candidateId: string, analysis: CandidateAnalysis) => Promise<void>;
}

type Counters = Omit<SessionResult, 'status' | 'error' | 'provider'>;

class BudgetExhaustedError extends Error {
  override name = 'BudgetExhaustedError';
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function persistProviderHealth(deps: Pick<ScanDeps, 'repos' | 'registry'>) {
  for (const h of deps.registry.snapshot()) await deps.repos.x.upsertSource(h);
}

/** Newest post id for since_id cursors. Only numeric (snowflake) ids are comparable. */
export function newestPostId(posts: XPostData[]): string | null {
  if (posts.length === 0 || !posts.every((p) => /^\d+$/.test(p.xPostId))) return null;
  return posts.reduce(
    (max, p) => (BigInt(p.xPostId) > BigInt(max) ? p.xPostId : max),
    posts[0]!.xPostId,
  );
}

const searchCursorKey = (query: string) =>
  `search:${createHash('sha256').update(query).digest('hex').slice(0, 16)}`;
const timelineCursorKey = (xUserId: string) => `timeline:${xUserId}`;

/** Starts the account loop at a rotating offset so a capped budget does not starve the tail. */
function rotate<T>(items: T[], now: number): T[] {
  if (items.length === 0) return items;
  const start = Math.floor(now / ROTATION_SLOT_MS) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

interface ScanRun {
  deps: ScanDeps;
  filters: ScannerFilters;
  sessionId: string;
  now: number;
  counters: Counters;
  accountsSeen: Set<string>;
  providersUsed: Set<string>;
  errors: string[];
  budget: number;
}

/** One budgeted provider call; records which provider served it and honours quota headers. */
async function call<T>(run: ScanRun, fn: (p: XProvider) => Promise<T>) {
  if (run.budget <= 0) throw new BudgetExhaustedError();
  run.budget -= 1;
  const outcome = await run.deps.registry.run(fn);
  run.providersUsed.add(outcome.provider.name);
  const rateLimit = (outcome.result as Partial<ProviderBatch> | null)?.rateLimit;
  if (rateLimit?.remaining === 0 && rateLimit.resetAt) {
    run.deps.registry.markExhausted(outcome.provider.name, new Date(rateLimit.resetAt));
  }
  return outcome;
}

async function ingestWithCursor(
  run: ScanRun,
  key: string,
  batch: ProviderBatch,
  provider: XProvider,
  fromMonitoredAccount: boolean,
) {
  await ingestBatch(
    {
      repos: run.deps.repos,
      filters: run.filters,
      sessionId: run.sessionId,
      now: run.now,
      fromMonitoredAccount,
      accountsSeen: run.accountsSeen,
      onCandidateCreated: run.deps.onCandidateCreated,
      logger: run.deps.logger,
    },
    batch,
    provider,
    run.counters,
  );
  // Advance the cursor only after the batch is stored, so a failure re-fetches it next time.
  const newest = newestPostId(batch.posts);
  if (newest) await run.deps.repos.scanner.setCursor(key, newest);
}

async function scanKeywords(run: ScanRun): Promise<void> {
  const query = buildSearchQuery(run.filters);
  if (!query) return;
  const key = searchCursorKey(query);
  try {
    const sinceId = (await run.deps.repos.scanner.getCursor(key)) ?? undefined;
    const { result, provider } = await call(run, (p) =>
      p.searchRecent({ query, maxResults: SEARCH_PAGE_SIZE, sinceId }),
    );
    await ingestWithCursor(run, key, result, provider, false);
  } catch (error) {
    run.errors.push(`Pencarian: ${message(error)}`);
  }
}

async function resolveProfile(run: ScanRun, handle: string): Promise<XProfile | null> {
  const known = await run.deps.repos.x.findAccountByUsername(handle);
  if (known && run.now - Date.parse(known.lastSeenAt) < PROFILE_REFRESH_MS) return known;
  const { result } = await call(run, (p) => p.getProfile(handle));
  return result;
}

async function scanMonitoredAccounts(run: ScanRun): Promise<void> {
  const { monitoredAccounts, excludedAccounts } = run.filters;
  const handles = monitoredAccounts.filter((h) => !excludedAccounts.includes(h));
  for (const handle of rotate(handles, run.now)) {
    try {
      const profile = await resolveProfile(run, handle);
      if (!profile) {
        run.errors.push(`@${handle}: tidak ditemukan`);
        continue;
      }
      const key = timelineCursorKey(profile.xUserId);
      const sinceId = (await run.deps.repos.scanner.getCursor(key)) ?? undefined;
      const { result, provider } = await call(run, (p) =>
        p.getUserPosts(profile.xUserId, TIMELINE_PAGE_SIZE, sinceId),
      );
      const batch = { ...result, profiles: [profile, ...result.profiles] };
      await ingestWithCursor(run, key, batch, provider, true);
    } catch (error) {
      if (error instanceof BudgetExhaustedError) {
        run.errors.push(
          `Batas ${MAX_REQUESTS_PER_SCAN} request per scan tercapai; akun lainnya dipindai pada scan berikutnya`,
        );
        break;
      }
      run.errors.push(`@${handle}: ${message(error)}`);
      if (error instanceof NoProviderAvailableError) break;
    }
  }
}

/**
 * One scan pass: fetch only new posts (since_id cursors), normalize + dedupe into storage,
 * apply filters, analyze and upsert candidates. Never initiates any transaction.
 */
export async function runScan(deps: ScanDeps): Promise<ScanSessionRecord> {
  const { repos, registry, logger } = deps;
  const now = deps.now ?? Date.now;
  const filters = await repos.scanner.getFilters();

  const skip = async (reason: string) => {
    const session = await repos.scanner.startSession({ provider: null, trigger: deps.trigger });
    return repos.scanner.finishSession(session.id, {
      ...emptyCounters(),
      provider: null,
      status: 'skipped',
      error: reason,
    });
  };
  if (registry.size === 0) return skip('Tidak ada provider X yang dikonfigurasi');
  if (filters.keywords.length === 0 && filters.monitoredAccounts.length === 0) {
    return skip('Belum ada kata kunci atau akun yang dipantau');
  }

  await persistProviderHealth(deps);
  const session = await repos.scanner.startSession({ provider: null, trigger: deps.trigger });
  const run: ScanRun = {
    deps,
    filters,
    sessionId: session.id,
    now: now(),
    counters: emptyCounters(),
    accountsSeen: new Set(),
    providersUsed: new Set(),
    errors: [],
    budget: MAX_REQUESTS_PER_SCAN,
  };
  await scanKeywords(run);
  await scanMonitoredAccounts(run);
  await persistProviderHealth(deps);

  const { counters, errors } = run;
  counters.accountsSeen = run.accountsSeen.size;
  const status =
    errors.length === 0 ? 'completed' : counters.postsFetched > 0 ? 'partial' : 'failed';
  if (errors.length > 0) logger.warn({ errors }, 'scan finished with errors');
  const finished = await repos.scanner.finishSession(session.id, {
    ...counters,
    status,
    provider: run.providersUsed.size > 0 ? [...run.providersUsed].join(',') : null,
    error: errors.length > 0 ? errors.join('; ') : null,
  });
  logger.info(
    { sessionId: session.id, status, provider: finished.provider, ...counters },
    'scan done',
  );
  return finished;
}

interface IngestContext {
  repos: Repositories;
  filters: ScannerFilters;
  sessionId: string;
  now: number;
  fromMonitoredAccount: boolean;
  accountsSeen: Set<string>;
  onCandidateCreated?: ScanDeps['onCandidateCreated'];
  logger: Logger;
}

async function ingestBatch(
  ctx: IngestContext,
  batch: ProviderBatch,
  provider: XProvider,
  counters: Counters,
): Promise<void> {
  const { repos, filters } = ctx;
  const profiles = new Map(batch.profiles.map((p) => [p.xUserId, p]));

  for (const post of batch.posts) {
    counters.postsFetched += 1;
    const profile = profiles.get(post.authorXUserId);
    if (!profile) continue; // cannot attribute the post to an account

    const { account } = await repos.x.upsertAccount(profile, provider.name);
    ctx.accountsSeen.add(account.id);
    const duplicate = findDuplicateAccount(profile, await repos.x.findDedupeCandidates(profile));
    if (duplicate && account.duplicateOfId !== duplicate.match.id) {
      await repos.x.markAccountDuplicate(account.id, duplicate.match.id);
    }

    const hash = contentHash(post.text);
    const { post: stored, isNew } = await repos.x.insertPost(post, {
      accountId: account.id,
      sourceName: provider.name,
      scanSessionId: ctx.sessionId,
      contentHash: hash,
    });
    if (isNew) counters.newPosts += 1;
    else counters.duplicatePosts += 1;
    if (filters.dedupeEnabled && !isNew) continue;

    const verdict = evaluateFilters(post, profile, filters, {
      fromMonitoredAccount: ctx.fromMonitoredAccount,
      now: ctx.now,
    });
    if (!verdict.pass) continue;

    const tokenAddress = extractEntities(post.text).addresses[0] ?? null;
    const history = await repos.x.recentPostsByAccount(account.id, HISTORY_SAMPLE);
    const analysis = analyzeCandidate({
      post,
      account: profile,
      accountPosts: history,
      duplicateContentCount: await repos.x.countContentDuplicates(hash, account.id),
      duplicateOf: duplicate
        ? { username: duplicate.match.username, reason: duplicate.reason }
        : null,
      sameTokenOtherAccounts: tokenAddress
        ? await repos.candidates.countByToken(tokenAddress, account.id)
        : 0,
      now: ctx.now,
    });
    if (!isProjectSignal(analysis)) continue;

    const { id: candidateId, isNew: created } = await repos.candidates.upsert({
      postId: stored.id,
      accountId: account.id,
      sourceName: provider.name,
      scanSessionId: ctx.sessionId,
      analysis,
    });
    if (!created) continue;
    counters.candidatesCreated += 1;
    try {
      await ctx.onCandidateCreated?.(candidateId, analysis);
    } catch (error) {
      ctx.logger.warn({ err: error, candidateId }, 'onCandidateCreated hook failed');
    }
  }
}

function emptyCounters(): Counters {
  return { postsFetched: 0, newPosts: 0, duplicatePosts: 0, accountsSeen: 0, candidatesCreated: 0 };
}
