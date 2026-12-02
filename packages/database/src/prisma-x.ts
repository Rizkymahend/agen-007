import { Prisma, type PrismaClient } from '@prisma/client';
import {
  DEFAULT_SCANNER_FILTERS,
  type CandidateAnalysis,
  type CandidateSummary,
  type ScanSessionRecord,
  type XAccountRecord,
  type XPostRecord,
} from '@agen-007/shared';
import { dedupePrefix, dedupePrefixPattern } from '@agen-007/shared';
import type { AiAnalysisRecord, AnalysisStatus, ClaudeAnalysis } from '@agen-007/ai';
import { HUMAN_FINAL_STATUSES } from '@agen-007/shared';
import { toAiView } from './ai-view.js';
import { EXCERPT_LENGTH, HAS_LINK, type XRepositories } from './x-repositories.js';

const FILTERS_ID = 1;
const DEDUPE_SHORTLIST_LIMIT = 200;
const POST_INCLUDE = { source: true, account: { select: { xUserId: true } } } as const;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

type AccountRow = Prisma.XAccountGetPayload<{ include: { source: true } }>;
type PostRow = Prisma.XPostGetPayload<{ include: typeof POST_INCLUDE }>;
type SessionRow = Prisma.ScanSessionGetPayload<object>;
type CandidateRow = Prisma.CandidateGetPayload<{
  include: { account: true; post: true; source: true };
}>;

const toAccount = (a: AccountRow): XAccountRecord => ({
  id: a.id,
  xUserId: a.xUserId,
  username: a.username,
  displayName: a.displayName,
  description: a.description,
  followers: a.followers,
  following: a.following,
  postCount: a.postCount,
  accountCreatedAt: iso(a.accountCreatedAt),
  verified: a.verified,
  profileUrl: a.profileUrl,
  sourceName: a.source.name,
  duplicateOfId: a.duplicateOfId,
  firstSeenAt: a.firstSeenAt.toISOString(),
  lastSeenAt: a.lastSeenAt.toISOString(),
});

const toPost = (p: PostRow): XPostRecord => ({
  id: p.id,
  xPostId: p.xPostId,
  authorXUserId: p.account.xUserId,
  accountId: p.accountId,
  text: p.text,
  lang: p.lang,
  postedAt: p.postedAt.toISOString(),
  metrics:
    p.likes === null && p.reposts === null && p.replies === null && p.views === null
      ? null
      : {
          likes: p.likes,
          reposts: p.reposts,
          replies: p.replies,
          quotes: p.quotes,
          views: p.views,
        },
  url: p.url,
  contentHash: p.contentHash,
  duplicateOfId: p.duplicateOfId,
  sourceName: p.source.name,
  fetchedAt: p.fetchedAt.toISOString(),
});

const toSession = (s: SessionRow): ScanSessionRecord => ({
  ...s,
  startedAt: s.startedAt.toISOString(),
  finishedAt: iso(s.finishedAt),
});

const toSummary = (c: CandidateRow): CandidateSummary => ({
  id: c.id,
  projectName: c.projectName,
  tokenAddress: c.tokenAddress,
  score: c.score,
  riskLevel: c.riskLevel,
  recommendation: c.recommendation as CandidateSummary['recommendation'],
  status: c.status,
  accountUsername: c.account.username,
  accountFollowers: c.account.followers,
  accountFollowing: c.account.following,
  accountPostCount: c.account.postCount,
  accountCreatedAt: iso(c.account.accountCreatedAt),
  accountHasLink: HAS_LINK.test(c.account.description),
  postExcerpt: c.post.text.slice(0, EXCERPT_LENGTH),
  provider: c.source.name,
  createdAt: c.createdAt.toISOString(),
  aiStatus: c.aiStatus,
  aiScore: c.aiScore,
  aiRiskScore: c.aiRiskScore,
  aiDecision: c.aiDecision,
  authorizationStatus: c.authorizationStatus,
});

type AiRow = Prisma.AiAnalysisGetPayload<object>;
const toAiRecord = (a: AiRow): AiAnalysisRecord => ({
  id: a.id,
  candidateId: a.candidateId,
  cacheKey: a.cacheKey,
  model: a.model,
  promptVersion: a.promptVersion,
  status: a.status as AnalysisStatus,
  output: a.output as ClaudeAnalysis | null,
  errors: a.errors,
  costMicroUsd: a.costMicroUsd,
  createdAt: a.createdAt.toISOString(),
});

export function createPrismaXRepositories(prisma: PrismaClient): XRepositories {
  const sourceId = async (name: string): Promise<string> => {
    const row = await prisma.xSource.findUnique({ where: { name }, select: { id: true } });
    if (!row) throw new Error(`Source ${name} not registered`);
    return row.id;
  };

  return {
    scanner: {
      async getFilters() {
        const row = await prisma.scannerFilters.findUnique({ where: { id: FILTERS_ID } });
        if (!row) return { ...DEFAULT_SCANNER_FILTERS };
        const { id: _id, updatedAt: _updatedAt, ...filters } = row;
        return filters;
      },
      async updateFilters(next) {
        await prisma.scannerFilters.upsert({
          where: { id: FILTERS_ID },
          create: { id: FILTERS_ID, ...next },
          update: next,
        });
        return { ...next };
      },
      async startSession({ provider, trigger }) {
        return toSession(await prisma.scanSession.create({ data: { provider, trigger } }));
      },
      async finishSession(id, result) {
        return toSession(
          await prisma.scanSession.update({
            where: { id },
            data: { ...result, finishedAt: new Date() },
          }),
        );
      },
      async listSessions(limit) {
        const rows = await prisma.scanSession.findMany({
          orderBy: { startedAt: 'desc' },
          take: limit,
        });
        return rows.map(toSession);
      },
      async recoverStaleSessions(reason) {
        const { count } = await prisma.scanSession.updateMany({
          where: { status: 'running' },
          data: { status: 'failed', error: reason, finishedAt: new Date() },
        });
        return count;
      },
      async getCursor(key) {
        const row = await prisma.scanCursor.findUnique({ where: { key } });
        return row?.sinceId ?? null;
      },
      async setCursor(key, sinceId) {
        await prisma.scanCursor.upsert({
          where: { key },
          create: { key, sinceId },
          update: { sinceId },
        });
      },
    },
    x: {
      async upsertSource(h) {
        const data = {
          kind: h.kind,
          status: h.status,
          lastError: h.lastError,
          lastCheckedAt: h.lastCheckedAt ? new Date(h.lastCheckedAt) : null,
          rateLimitResetAt: h.rateLimitResetAt ? new Date(h.rateLimitResetAt) : null,
          requestsOk: h.requestsOk,
          requestsFailed: h.requestsFailed,
        };
        await prisma.xSource.upsert({
          where: { name: h.name },
          create: { name: h.name, ...data },
          update: data,
        });
      },
      async listSources() {
        const rows = await prisma.xSource.findMany({ orderBy: { createdAt: 'asc' } });
        return rows.map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.kind,
          status: s.status,
          lastError: s.lastError,
          lastCheckedAt: iso(s.lastCheckedAt),
          rateLimitResetAt: iso(s.rateLimitResetAt),
          requestsOk: s.requestsOk,
          requestsFailed: s.requestsFailed,
        }));
      },
      async upsertAccount(profile, sourceName) {
        const fields = {
          username: profile.username,
          displayName: profile.displayName,
          description: profile.description,
          followers: profile.followers,
          following: profile.following,
          postCount: profile.postCount,
          accountCreatedAt: profile.accountCreatedAt ? new Date(profile.accountCreatedAt) : null,
          verified: profile.verified,
          profileUrl: profile.profileUrl,
        };
        const existing = await prisma.xAccount.findUnique({ where: { xUserId: profile.xUserId } });
        if (existing) {
          const updated = await prisma.xAccount.update({
            where: { id: existing.id },
            data: { ...fields, lastSeenAt: new Date() },
            include: { source: true },
          });
          return { account: toAccount(updated), isNew: false };
        }
        const created = await prisma.xAccount.create({
          data: { ...fields, xUserId: profile.xUserId, sourceId: await sourceId(sourceName) },
          include: { source: true },
        });
        return { account: toAccount(created), isNew: true };
      },
      async markAccountDuplicate(accountId, duplicateOfId) {
        await prisma.xAccount.update({ where: { id: accountId }, data: { duplicateOfId } });
      },
      async findDedupeCandidates(profile) {
        // Same rule as the in-memory repo: equal display name, or the same canonical 4-char
        // handle prefix (separators ignored, look-alike digits mapped). The regex is a bound
        // parameter built from [a-z0-9] only, so it cannot inject SQL.
        const prefix = dedupePrefix(profile.username);
        const name = profile.displayName.toLowerCase();
        const pattern = prefix ? dedupePrefixPattern(prefix) : '$^';
        const matches = await prisma.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM x_accounts
          WHERE "xUserId" <> ${profile.xUserId}
            AND (lower("displayName") = ${name} OR username ~* ${pattern})
          LIMIT ${DEDUPE_SHORTLIST_LIMIT}`;
        if (matches.length === 0) return [];
        const rows = await prisma.xAccount.findMany({
          where: { id: { in: matches.map((m) => m.id) } },
          include: { source: true },
        });
        return rows.map(toAccount);
      },
      async findAccountByUsername(username) {
        const row = await prisma.xAccount.findFirst({
          where: { username: { equals: username, mode: 'insensitive' } },
          include: { source: true },
        });
        return row ? toAccount(row) : null;
      },
      async insertPost(post, input) {
        const existing = await prisma.xPost.findUnique({
          where: { xPostId: post.xPostId },
          include: POST_INCLUDE,
        });
        if (existing) return { post: toPost(existing), isNew: false };
        const original = await prisma.xPost.findFirst({
          where: { contentHash: input.contentHash },
          orderBy: { postedAt: 'asc' },
          select: { id: true },
        });
        const created = await prisma.xPost.create({
          data: {
            xPostId: post.xPostId,
            accountId: input.accountId,
            text: post.text,
            lang: post.lang,
            postedAt: new Date(post.postedAt),
            likes: post.metrics?.likes ?? null,
            reposts: post.metrics?.reposts ?? null,
            replies: post.metrics?.replies ?? null,
            quotes: post.metrics?.quotes ?? null,
            views: post.metrics?.views ?? null,
            url: post.url,
            contentHash: input.contentHash,
            duplicateOfId: original?.id ?? null,
            sourceId: await sourceId(input.sourceName),
            scanSessionId: input.scanSessionId,
          },
          include: POST_INCLUDE,
        });
        return { post: toPost(created), isNew: true };
      },
      countContentDuplicates: (contentHash, excludeAccountId) =>
        prisma.xPost.count({ where: { contentHash, accountId: { not: excludeAccountId } } }),
      async recentPostsByAccount(accountId, limit) {
        const rows = await prisma.xPost.findMany({
          where: { accountId },
          orderBy: { postedAt: 'desc' },
          take: limit,
          include: POST_INCLUDE,
        });
        return rows.map(toPost);
      },
    },
    candidates: {
      async list({ limit, offset, q, status, risk, minScore, sort }) {
        const where: Prisma.CandidateWhereInput = {
          ...(status ? { status } : {}),
          ...(risk ? { riskLevel: risk } : {}),
          ...(minScore !== undefined ? { score: { gte: minScore } } : {}),
          ...(q
            ? {
                OR: [
                  { projectName: { contains: q, mode: 'insensitive' } },
                  { tokenAddress: { contains: q, mode: 'insensitive' } },
                  { account: { username: { contains: q, mode: 'insensitive' } } },
                  { post: { text: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        };
        const [rows, total] = await prisma.$transaction([
          prisma.candidate.findMany({
            where,
            include: { account: true, post: true, source: true },
            orderBy: sort === 'score' ? { score: 'desc' } : { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          prisma.candidate.count({ where }),
        ]);
        return { items: rows.map(toSummary), total };
      },
      async get(id) {
        const row = await prisma.candidate.findUnique({
          where: { id },
          include: {
            account: { include: { source: true } },
            post: { include: POST_INCLUDE },
            source: true,
            reviews: { orderBy: { createdAt: 'desc' } },
            aiAnalyses: { orderBy: { createdAt: 'desc' }, take: 1 },
          },
        });
        if (!row) return null;
        return {
          ...toSummary(row),
          analysis: row.analysis as unknown as CandidateAnalysis,
          account: toAccount(row.account),
          post: toPost(row.post),
          source: {
            provider: row.source.name,
            providerKind: row.source.kind,
            fetchedAt: row.post.fetchedAt.toISOString(),
            url: row.post.url,
          },
          reviews: row.reviews.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
          aiAnalysis: toAiView(row.aiAnalyses[0] ? toAiRecord(row.aiAnalyses[0]) : null),
        };
      },
      async upsert({ postId, accountId, sourceName, scanSessionId, analysis }) {
        const fields = {
          projectName: analysis.projectName,
          tokenAddress: analysis.tokenAddress,
          score: analysis.score,
          riskLevel: analysis.riskLevel,
          recommendation: analysis.recommendation,
          analysis: analysis as unknown as Prisma.InputJsonValue,
        };
        const existing = await prisma.candidate.findUnique({
          where: { postId },
          select: { id: true },
        });
        if (existing) {
          await prisma.candidate.update({ where: { id: existing.id }, data: fields });
          return { id: existing.id, isNew: false };
        }
        const created = await prisma.candidate.create({
          data: {
            ...fields,
            postId,
            accountId,
            scanSessionId,
            sourceId: await sourceId(sourceName),
          },
          select: { id: true },
        });
        return { id: created.id, isNew: true };
      },
      async addReview(id, { decision, note }) {
        const exists = await prisma.candidate.findUnique({ where: { id }, select: { id: true } });
        if (!exists) return null;
        const [review] = await prisma.$transaction([
          prisma.candidateReview.create({ data: { candidateId: id, decision, note } }),
          prisma.candidate.update({ where: { id }, data: { status: decision } }),
        ]);
        return { ...review, createdAt: review.createdAt.toISOString() };
      },
      count: () => prisma.candidate.count(),
      async countByToken(tokenAddress, excludeAccountId) {
        const rows = await prisma.candidate.findMany({
          where: {
            tokenAddress: { equals: tokenAddress, mode: 'insensitive' },
            accountId: { not: excludeAccountId },
          },
          distinct: ['accountId'],
          select: { accountId: true },
        });
        return rows.length;
      },
      async applyAiResult(id, update) {
        const { status, ...ai } = update;
        const { count } = await prisma.candidate.updateMany({
          where: { id },
          data: { ...ai, aiAnalyzedAt: new Date() },
        });
        if (count === 0) return false;
        if (status) {
          // Never overwrite a decision a human has already made.
          await prisma.candidate.updateMany({
            where: { id, status: { notIn: [...HUMAN_FINAL_STATUSES] } },
            data: { status },
          });
        }
        return true;
      },
    },
    ai: {
      async findCompletedByCacheKey(cacheKey) {
        const row = await prisma.aiAnalysis.findUnique({ where: { cacheKey } });
        return row && row.status === 'completed' ? toAiRecord(row) : null;
      },
      async saveAnalysis(record) {
        const row = await prisma.aiAnalysis.create({
          data: {
            ...record,
            output:
              record.output === null ? Prisma.DbNull : (record.output as Prisma.InputJsonValue),
          },
        });
        return toAiRecord(row);
      },
      async recordUsage(entry) {
        await prisma.apiUsage.create({ data: { ...entry } });
      },
      async spentMicroUsdSince(since) {
        const { _sum } = await prisma.apiUsage.aggregate({
          where: { createdAt: { gte: since } },
          _sum: { costMicroUsd: true },
        });
        return _sum.costMicroUsd ?? 0;
      },
      async usageSince(since) {
        const { _sum, _count } = await prisma.apiUsage.aggregate({
          where: { createdAt: { gte: since } },
          _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
          _count: { _all: true },
        });
        return {
          calls: _count._all,
          inputTokens: _sum.inputTokens ?? 0,
          outputTokens: _sum.outputTokens ?? 0,
          costMicroUsd: _sum.costMicroUsd ?? 0,
        };
      },
      async latestForCandidate(candidateId) {
        const row = await prisma.aiAnalysis.findFirst({
          where: { candidateId },
          orderBy: { createdAt: 'desc' },
        });
        return row ? toAiRecord(row) : null;
      },
    },
  };
}
