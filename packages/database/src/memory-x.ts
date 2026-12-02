import { randomUUID } from 'node:crypto';
import {
  DEFAULT_SCANNER_FILTERS,
  type CandidateAnalysis,
  type CandidateDetail,
  type CandidateReviewRecord,
  type CandidateStatus,
  type CandidateSummary,
  type ScanSessionRecord,
  type ScannerFilters,
  type XAccountRecord,
  type XPostRecord,
  type XSourceRecord,
} from '@agen-007/shared';
import { dedupePrefix } from '@agen-007/shared';
import type { AiAnalysisRecord, AiUsageEntry } from '@agen-007/ai';
import { HUMAN_FINAL_STATUSES } from '@agen-007/shared';
import { DuplicateError } from './repositories.js';
import { toAiView } from './ai-view.js';
import { EXCERPT_LENGTH, HAS_LINK, type XRepositories } from './x-repositories.js';

interface CandidateRow {
  id: string;
  postId: string;
  accountId: string;
  sourceName: string;
  scanSessionId: string | null;
  analysis: CandidateAnalysis;
  status: CandidateStatus;
  createdAt: string;
  aiStatus: string | null;
  aiScore: number | null;
  aiRiskScore: number | null;
  aiDecision: string | null;
  authorizationStatus: string;
}

/** In-memory X repositories for tests. Starts empty. */
export function createMemoryXRepositories(): XRepositories {
  let filters: ScannerFilters = { ...DEFAULT_SCANNER_FILTERS };
  let sessions: ScanSessionRecord[] = [];
  let sources: XSourceRecord[] = [];
  let accounts: XAccountRecord[] = [];
  let posts: XPostRecord[] = [];
  let candidates: CandidateRow[] = [];
  let reviews: CandidateReviewRecord[] = [];
  let cursors = new Map<string, string>();
  let aiAnalyses: AiAnalysisRecord[] = [];
  let aiUsage: Array<AiUsageEntry & { createdAt: string }> = [];

  const latestAi = (candidateId: string) =>
    aiAnalyses
      .filter((a) => a.candidateId === candidateId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;

  const summarize = (c: CandidateRow): CandidateSummary => {
    const account = accounts.find((a) => a.id === c.accountId)!;
    const post = posts.find((p) => p.id === c.postId)!;
    return {
      id: c.id,
      projectName: c.analysis.projectName,
      tokenAddress: c.analysis.tokenAddress,
      score: c.analysis.score,
      riskLevel: c.analysis.riskLevel,
      recommendation: c.analysis.recommendation,
      status: c.status,
      accountUsername: account.username,
      accountFollowers: account.followers,
      accountFollowing: account.following,
      accountPostCount: account.postCount,
      accountCreatedAt: account.accountCreatedAt,
      accountHasLink: HAS_LINK.test(account.description),
      postExcerpt: post.text.slice(0, EXCERPT_LENGTH),
      provider: c.sourceName,
      createdAt: c.createdAt,
      aiStatus: c.aiStatus,
      aiScore: c.aiScore,
      aiRiskScore: c.aiRiskScore,
      aiDecision: c.aiDecision,
      authorizationStatus: c.authorizationStatus,
    };
  };

  return {
    scanner: {
      getFilters: async () => structuredClone(filters),
      updateFilters: async (next) => {
        filters = structuredClone(next);
        return structuredClone(filters);
      },
      startSession: async ({ provider, trigger }) => {
        const session: ScanSessionRecord = {
          id: randomUUID(),
          status: 'running',
          provider,
          trigger,
          startedAt: new Date().toISOString(),
          finishedAt: null,
          postsFetched: 0,
          newPosts: 0,
          duplicatePosts: 0,
          accountsSeen: 0,
          candidatesCreated: 0,
          error: null,
        };
        sessions = [...sessions, session];
        return { ...session };
      },
      finishSession: async (id, result) => {
        const current = sessions.find((s) => s.id === id);
        if (!current) throw new Error(`Unknown session ${id}`);
        const done = { ...current, ...result, finishedAt: new Date().toISOString() };
        sessions = sessions.map((s) => (s.id === id ? done : s));
        return { ...done };
      },
      listSessions: async (limit) => [...sessions].reverse().slice(0, limit),
      recoverStaleSessions: async (reason) => {
        const stale = sessions.filter((s) => s.status === 'running').length;
        const finishedAt = new Date().toISOString();
        sessions = sessions.map((s) =>
          s.status === 'running' ? { ...s, status: 'failed', error: reason, finishedAt } : s,
        );
        return stale;
      },
      getCursor: async (key) => cursors.get(key) ?? null,
      setCursor: async (key, sinceId) => {
        cursors = new Map(cursors).set(key, sinceId);
      },
    },
    x: {
      upsertSource: async (health) => {
        const existing = sources.find((s) => s.name === health.name);
        const row: XSourceRecord = { id: existing?.id ?? randomUUID(), ...health };
        sources = existing
          ? sources.map((s) => (s.name === health.name ? row : s))
          : [...sources, row];
      },
      listSources: async () => sources.map((s) => ({ ...s })),
      upsertAccount: async (profile, sourceName) => {
        const now = new Date().toISOString();
        const existing = accounts.find((a) => a.xUserId === profile.xUserId);
        if (existing) {
          const updated = { ...existing, ...profile, lastSeenAt: now };
          accounts = accounts.map((a) => (a.id === existing.id ? updated : a));
          return { account: { ...updated }, isNew: false };
        }
        const created: XAccountRecord = {
          ...profile,
          id: randomUUID(),
          sourceName,
          duplicateOfId: null,
          firstSeenAt: now,
          lastSeenAt: now,
        };
        accounts = [...accounts, created];
        return { account: { ...created }, isNew: true };
      },
      markAccountDuplicate: async (accountId, duplicateOfId) => {
        accounts = accounts.map((a) => (a.id === accountId ? { ...a, duplicateOfId } : a));
      },
      findDedupeCandidates: async (profile) => {
        const name = profile.displayName.toLowerCase();
        const prefix = dedupePrefix(profile.username);
        return accounts.filter(
          (a) =>
            a.xUserId !== profile.xUserId &&
            (a.displayName.toLowerCase() === name || dedupePrefix(a.username) === prefix),
        );
      },
      findAccountByUsername: async (username) =>
        accounts.find((a) => a.username.toLowerCase() === username.toLowerCase()) ?? null,
      insertPost: async (post, input) => {
        const existing = posts.find((p) => p.xPostId === post.xPostId);
        if (existing) return { post: { ...existing }, isNew: false };
        const original = posts.find((p) => p.contentHash === input.contentHash);
        const created: XPostRecord = {
          ...post,
          id: randomUUID(),
          accountId: input.accountId,
          contentHash: input.contentHash,
          duplicateOfId: original?.id ?? null,
          sourceName: input.sourceName,
          fetchedAt: new Date().toISOString(),
        };
        posts = [...posts, created];
        return { post: { ...created }, isNew: true };
      },
      countContentDuplicates: async (hash, excludeAccountId) =>
        posts.filter((p) => p.contentHash === hash && p.accountId !== excludeAccountId).length,
      recentPostsByAccount: async (accountId, limit) =>
        posts
          .filter((p) => p.accountId === accountId)
          .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
          .slice(0, limit),
    },
    candidates: {
      list: async ({ limit, offset, q, status, risk, minScore, sort }) => {
        const needle = q?.toLowerCase();
        const rows = candidates
          .map((c) => ({ row: c, summary: summarize(c) }))
          .filter(({ row, summary }) => {
            if (status && row.status !== status) return false;
            if (risk && summary.riskLevel !== risk) return false;
            if (minScore !== undefined && summary.score < minScore) return false;
            if (!needle) return true;
            const text = posts.find((p) => p.id === row.postId)?.text ?? '';
            return [summary.projectName, summary.tokenAddress, summary.accountUsername, text]
              .filter(Boolean)
              .some((v) => v!.toLowerCase().includes(needle));
          })
          .map(({ summary }) => summary)
          .sort((a, b) =>
            sort === 'score' ? b.score - a.score : b.createdAt.localeCompare(a.createdAt),
          );
        return { items: rows.slice(offset, offset + limit), total: rows.length };
      },
      get: async (id) => {
        const row = candidates.find((c) => c.id === id);
        if (!row) return null;
        const account = accounts.find((a) => a.id === row.accountId)!;
        const post = posts.find((p) => p.id === row.postId)!;
        const source = sources.find((s) => s.name === row.sourceName);
        const detail: CandidateDetail = {
          ...summarize(row),
          analysis: structuredClone(row.analysis),
          account: { ...account },
          post: { ...post },
          source: {
            provider: row.sourceName,
            providerKind: source?.kind ?? 'official',
            fetchedAt: post.fetchedAt,
            url: post.url,
          },
          reviews: reviews
            .filter((r) => r.candidateId === id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          aiAnalysis: toAiView(latestAi(id)),
        };
        return detail;
      },
      upsert: async (input) => {
        const existing = candidates.find((c) => c.postId === input.postId);
        if (existing) {
          candidates = candidates.map((c) =>
            c.id === existing.id ? { ...c, analysis: input.analysis } : c,
          );
          return { id: existing.id, isNew: false };
        }
        const row: CandidateRow = {
          id: randomUUID(),
          ...input,
          status: 'new',
          createdAt: new Date().toISOString(),
          aiStatus: null,
          aiScore: null,
          aiRiskScore: null,
          aiDecision: null,
          authorizationStatus: 'unverified',
        };
        candidates = [...candidates, row];
        return { id: row.id, isNew: true };
      },
      addReview: async (id, { decision, note }) => {
        if (!candidates.some((c) => c.id === id)) return null;
        const review: CandidateReviewRecord = {
          id: randomUUID(),
          candidateId: id,
          decision,
          note,
          createdAt: new Date().toISOString(),
        };
        reviews = [...reviews, review];
        candidates = candidates.map((c) => (c.id === id ? { ...c, status: decision } : c));
        return review;
      },
      count: async () => candidates.length,
      countByToken: async (tokenAddress, excludeAccountId) =>
        new Set(
          candidates
            .filter(
              (c) =>
                c.analysis.tokenAddress?.toLowerCase() === tokenAddress.toLowerCase() &&
                c.accountId !== excludeAccountId,
            )
            .map((c) => c.accountId),
        ).size,
      applyAiResult: async (id, update) => {
        const row = candidates.find((c) => c.id === id);
        if (!row) return false;
        const { status, ...ai } = update;
        const keepStatus = !status || HUMAN_FINAL_STATUSES.includes(row.status);
        candidates = candidates.map((c) =>
          c.id === id ? { ...c, ...ai, status: keepStatus ? c.status : status } : c,
        );
        return true;
      },
    },
    ai: {
      findCompletedByCacheKey: async (key) =>
        aiAnalyses.find((a) => a.cacheKey === key && a.status === 'completed') ?? null,
      saveAnalysis: async (record) => {
        if (record.cacheKey && aiAnalyses.some((a) => a.cacheKey === record.cacheKey)) {
          throw new DuplicateError('AI analysis cache key already stored');
        }
        const saved: AiAnalysisRecord = {
          ...structuredClone(record),
          id: randomUUID(),
          createdAt: new Date().toISOString(),
        };
        aiAnalyses = [...aiAnalyses, saved];
        return saved;
      },
      recordUsage: async (entry) => {
        aiUsage = [...aiUsage, { ...entry, createdAt: new Date().toISOString() }];
      },
      spentMicroUsdSince: async (since) =>
        aiUsage
          .filter((u) => Date.parse(u.createdAt) >= since.getTime())
          .reduce((sum, u) => sum + u.costMicroUsd, 0),
      usageSince: async (since) => {
        const rows = aiUsage.filter((u) => Date.parse(u.createdAt) >= since.getTime());
        return {
          calls: rows.length,
          inputTokens: rows.reduce((s, u) => s + u.inputTokens, 0),
          outputTokens: rows.reduce((s, u) => s + u.outputTokens, 0),
          costMicroUsd: rows.reduce((s, u) => s + u.costMicroUsd, 0),
        };
      },
      latestForCandidate: async (candidateId) => latestAi(candidateId),
    },
  };
}
