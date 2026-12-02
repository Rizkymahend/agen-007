import { z } from 'zod';
import { CANDIDATE_STATUSES, type CandidateStatus } from './types.js';

export type ProviderKind = 'official' | 'third_party';
export type ProviderStatus = 'up' | 'degraded' | 'down' | 'rate_limited' | 'disabled';

export interface EngagementMetrics {
  likes: number | null;
  reposts: number | null;
  replies: number | null;
  quotes: number | null;
  views: number | null;
}

/** Provider-agnostic public X profile. Unknown values are null, never guessed. */
export interface XProfile {
  xUserId: string;
  username: string;
  displayName: string;
  description: string;
  followers: number | null;
  following: number | null;
  postCount: number | null;
  accountCreatedAt: string | null;
  verified: boolean | null;
  profileUrl: string;
}

/** Provider-agnostic public X post with UTC ISO timestamp. */
export interface XPostData {
  xPostId: string;
  authorXUserId: string;
  text: string;
  lang: string;
  postedAt: string;
  metrics: EngagementMetrics | null;
  url: string;
}

export interface SourceAttribution {
  provider: string;
  providerKind: ProviderKind;
  fetchedAt: string;
  url: string;
}

export interface XSourceRecord {
  id: string;
  name: string;
  kind: ProviderKind;
  status: ProviderStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  rateLimitResetAt: string | null;
  requestsOk: number;
  requestsFailed: number;
}

export interface XAccountRecord extends XProfile {
  id: string;
  sourceName: string;
  duplicateOfId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface XPostRecord extends XPostData {
  id: string;
  accountId: string;
  contentHash: string;
  duplicateOfId: string | null;
  sourceName: string;
  fetchedAt: string;
}

export const RISK_LEVELS = ['low', 'medium', 'high', 'critical'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export type IndicatorSeverity = 'info' | 'warn' | 'high';

export interface RiskIndicator {
  code: string;
  severity: IndicatorSeverity;
  detail: string;
}

export const ANALYSIS_DIMENSIONS = [
  'authenticity',
  'accountHistory',
  'postingConsistency',
  'projectMetadata',
  'launchAnnouncement',
  'scamRisk',
  'duplicateRisk',
] as const;
export type AnalysisDimension = (typeof ANALYSIS_DIMENSIONS)[number];

export type Recommendation = 'review' | 'watch' | 'ignore';

/**
 * Structured analyzer output. `actionable` is the literal `false`: analysis is
 * informational and can never trigger a financial transaction on its own.
 */
export interface CandidateAnalysis {
  analyzerVersion: string;
  score: number;
  riskLevel: RiskLevel;
  recommendation: Recommendation;
  dimensions: Record<AnalysisDimension, number>;
  indicators: RiskIndicator[];
  projectName: string | null;
  tokenAddress: string | null;
  actionable: false;
}

export interface CandidateSummary {
  id: string;
  projectName: string | null;
  tokenAddress: string | null;
  score: number;
  riskLevel: RiskLevel;
  recommendation: Recommendation;
  status: CandidateStatus;
  accountUsername: string;
  accountFollowers: number | null;
  accountFollowing: number | null;
  accountPostCount: number | null;
  accountCreatedAt: string | null;
  /** True when the profile bio contains a link (website). */
  accountHasLink: boolean;
  postExcerpt: string;
  provider: string;
  createdAt: string;
  aiStatus: string | null;
  aiScore: number | null;
  aiRiskScore: number | null;
  aiDecision: string | null;
  authorizationStatus: string;
}

export type ReviewDecision = 'reviewing' | 'accepted' | 'rejected' | 'archived';

export interface CandidateReviewRecord {
  id: string;
  candidateId: string;
  decision: ReviewDecision;
  note: string;
  createdAt: string;
}

export interface CandidateDetail extends CandidateSummary {
  analysis: CandidateAnalysis;
  account: XAccountRecord;
  post: XPostRecord;
  source: SourceAttribution;
  reviews: CandidateReviewRecord[];
  aiAnalysis: AiAnalysisView | null;
}

/** Latest stored Claude analysis for display. `output` follows the analyzer's JSON schema. */
export interface AiAnalysisView {
  id: string;
  status: string;
  model: string;
  promptVersion: string;
  output: Record<string, unknown> | null;
  errors: string[];
  costMicroUsd: number;
  createdAt: string;
}

export type ScanStatus = 'running' | 'completed' | 'partial' | 'failed' | 'skipped';

export interface ScanSessionRecord {
  id: string;
  status: ScanStatus;
  provider: string | null;
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  postsFetched: number;
  newPosts: number;
  duplicatePosts: number;
  accountsSeen: number;
  candidatesCreated: number;
  error: string | null;
}

export type ScannerState = 'scanning' | 'idle' | 'disabled' | 'no_provider' | 'offline';

export interface ScannerStatus {
  state: ScannerState;
  lastScan: ScanSessionRecord | null;
  nextScanAt: string | null;
  totalCandidates: number;
  providers: XSourceRecord[];
}

const MIN_SCAN_INTERVAL_SECONDS = 60;
const MAX_SCAN_INTERVAL_SECONDS = 86_400;
const MAX_LIST_ITEMS = 50;

const termList = z
  .array(z.string().trim().min(1).max(64))
  .max(MAX_LIST_ITEMS)
  .transform((items) => [...new Set(items.map((i) => i.toLowerCase()))]);

const handleList = z
  .array(
    z
      .string()
      .trim()
      .regex(/^@?[A-Za-z0-9_]{1,15}$/, 'Username X tidak valid'),
  )
  .max(MAX_LIST_ITEMS)
  .transform((items) => [...new Set(items.map((i) => i.replace(/^@/, '').toLowerCase()))]);

const optionalCount = z.number().int().min(0).nullable();

export const scannerFiltersSchema = z
  .object({
    scannerEnabled: z.boolean(),
    keywords: termList,
    excludedKeywords: termList,
    monitoredAccounts: handleList,
    excludedAccounts: handleList,
    languages: z.array(z.string().regex(/^[a-z]{2}$/, 'Kode bahasa 2 huruf, mis. en, id')).max(20),
    minFollowers: optionalCount,
    maxFollowers: optionalCount,
    minAccountAgeDays: optionalCount,
    minPosts: optionalCount,
    scanIntervalSeconds: z
      .number()
      .int()
      .min(MIN_SCAN_INTERVAL_SECONDS)
      .max(MAX_SCAN_INTERVAL_SECONDS),
    dedupeEnabled: z.boolean(),
  })
  .strict()
  .refine(
    (f) => f.minFollowers === null || f.maxFollowers === null || f.minFollowers <= f.maxFollowers,
    { message: 'minFollowers harus ≤ maxFollowers', path: ['maxFollowers'] },
  );

export type ScannerFilters = z.infer<typeof scannerFiltersSchema>;

export const DEFAULT_SCANNER_FILTERS: Readonly<ScannerFilters> = Object.freeze({
  scannerEnabled: false,
  keywords: [],
  excludedKeywords: [],
  monitoredAccounts: [],
  excludedAccounts: [],
  languages: [],
  minFollowers: null,
  maxFollowers: null,
  minAccountAgeDays: null,
  minPosts: null,
  scanIntervalSeconds: 900,
  dedupeEnabled: true,
});

export const candidateQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().max(100).optional(),
  status: z.enum(CANDIDATE_STATUSES).optional(),
  risk: z.enum(RISK_LEVELS).optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  sort: z.enum(['newest', 'score']).default('newest'),
});

export type CandidateQuery = z.infer<typeof candidateQuerySchema>;

export const candidateReviewSchema = z
  .object({
    decision: z.enum(['reviewing', 'accepted', 'rejected', 'archived']),
    note: z.string().trim().max(1000).default(''),
  })
  .strict();
