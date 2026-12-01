import type {
  CandidateAnalysis,
  CandidateDetail,
  CandidateQuery,
  CandidateReviewRecord,
  CandidateSummary,
  Page,
  ProviderKind,
  ProviderStatus,
  ReviewDecision,
  ScanSessionRecord,
  ScanStatus,
  ScannerFilters,
  XAccountRecord,
  XPostData,
  XPostRecord,
  XProfile,
  XSourceRecord,
} from '@agen-007/shared';

export interface SourceHealthInput {
  name: string;
  kind: ProviderKind;
  status: ProviderStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  rateLimitResetAt: string | null;
  requestsOk: number;
  requestsFailed: number;
}

export interface SessionResult {
  status: ScanStatus;
  provider: string | null;
  postsFetched: number;
  newPosts: number;
  duplicatePosts: number;
  accountsSeen: number;
  candidatesCreated: number;
  error: string | null;
}

export interface PostInsertInput {
  accountId: string;
  sourceName: string;
  scanSessionId: string | null;
  contentHash: string;
}

export interface CandidateInput {
  postId: string;
  accountId: string;
  sourceName: string;
  scanSessionId: string | null;
  analysis: CandidateAnalysis;
}

export const EXCERPT_LENGTH = 160;

/** Persistence for the X Intelligence engine (scanner, accounts, posts, candidates). */
export interface XRepositories {
  scanner: {
    getFilters(): Promise<ScannerFilters>;
    updateFilters(next: ScannerFilters): Promise<ScannerFilters>;
    startSession(input: { provider: string | null; trigger: string }): Promise<ScanSessionRecord>;
    finishSession(id: string, result: SessionResult): Promise<ScanSessionRecord>;
    listSessions(limit: number): Promise<ScanSessionRecord[]>;
    /** Marks sessions left `running` by a crashed/stopped worker as failed. Returns how many. */
    recoverStaleSessions(reason: string): Promise<number>;
    getCursor(key: string): Promise<string | null>;
    setCursor(key: string, sinceId: string): Promise<void>;
  };
  x: {
    upsertSource(health: SourceHealthInput): Promise<void>;
    listSources(): Promise<XSourceRecord[]>;
    upsertAccount(
      profile: XProfile,
      sourceName: string,
    ): Promise<{ account: XAccountRecord; isNew: boolean }>;
    markAccountDuplicate(accountId: string, duplicateOfId: string): Promise<void>;
    /** Accounts that could be duplicates of `profile` (same display name or similar handle prefix). */
    findDedupeCandidates(profile: XProfile): Promise<XAccountRecord[]>;
    findAccountByUsername(username: string): Promise<XAccountRecord | null>;
    insertPost(
      post: XPostData,
      input: PostInsertInput,
    ): Promise<{ post: XPostRecord; isNew: boolean }>;
    countContentDuplicates(contentHash: string, excludeAccountId: string): Promise<number>;
    recentPostsByAccount(accountId: string, limit: number): Promise<XPostRecord[]>;
  };
  candidates: {
    list(query: CandidateQuery): Promise<Page<CandidateSummary>>;
    get(id: string): Promise<CandidateDetail | null>;
    upsert(input: CandidateInput): Promise<{ id: string; isNew: boolean }>;
    addReview(
      id: string,
      review: { decision: ReviewDecision; note: string },
    ): Promise<CandidateReviewRecord | null>;
    count(): Promise<number>;
    countByToken(tokenAddress: string, excludeAccountId: string): Promise<number>;
  };
}

/** Prefix used to shortlist similar handles before fuzzy matching in code. */
export const dedupePrefix = (username: string): string =>
  username
    .toLowerCase()
    .replace(/[_.\-0-9]/g, '')
    .slice(0, 4);
