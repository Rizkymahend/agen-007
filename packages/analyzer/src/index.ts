import type {
  AnalysisDimension,
  CandidateAnalysis,
  Recommendation,
  RiskIndicator,
  RiskLevel,
  XPostData,
  XProfile,
} from '@agen-007/shared';
import { containsTerm, extractEntities, stripNoise } from '@agen-007/x-connectors';

export const ANALYZER_VERSION = 'rules-1';

const DAY_MS = 86_400_000;
const FULL_AGE_DAYS = 365;
const FULL_POST_COUNT = 500;
const NEW_ACCOUNT_DAYS = 7;
const CONSISTENCY_WINDOW_DAYS = 30;
const BURST_WINDOW_MS = 3_600_000;
const BURST_POSTS = 8;

const LAUNCH_TERMS = [
  'launch',
  'launching',
  'launched',
  'now live',
  'is live',
  'fair launch',
  'stealth launch',
  'presale',
  'pre-sale',
  'mint',
  'contract address',
  'ca:',
  'listing',
  'listed',
  'rilis',
  'peluncuran',
  'meluncur',
  'sudah live',
];

const SCAM_TERMS: Array<[string, number, string]> = [
  ['guaranteed', 20, 'Menjanjikan keuntungan pasti'],
  ['100x', 15, 'Klaim pengembalian ekstrem (100x)'],
  ['1000x', 20, 'Klaim pengembalian ekstrem (1000x)'],
  ['double your', 25, 'Janji melipatgandakan dana'],
  ['send eth', 30, 'Meminta kiriman dana'],
  ['send bnb', 30, 'Meminta kiriman dana'],
  ['seed phrase', 40, 'Menyebut seed phrase'],
  ['private key', 40, 'Menyebut private key'],
  ['connect wallet', 15, 'Ajakan connect wallet'],
  ['claim now', 15, 'Ajakan klaim mendesak'],
  ['free airdrop', 15, 'Airdrop gratis (pola umum penipuan)'],
  ['giveaway', 10, 'Giveaway (pola umum penipuan)'],
  ['dm me', 10, 'Mengarahkan ke DM'],
  ['last chance', 10, 'Tekanan waktu'],
  ['hurry', 8, 'Tekanan waktu'],
  ['dijamin', 20, 'Menjanjikan keuntungan pasti'],
];

export interface AnalyzerInput {
  post: XPostData;
  account: XProfile;
  /** Recent posts by the same account already stored, used for consistency. */
  accountPosts: XPostData[];
  /** Earlier stored posts with identical normalized content from other accounts. */
  duplicateContentCount: number;
  /** Set when the account looks like a copy/impersonation of an older account. */
  duplicateOf: { username: string; reason: string } | null;
  /** Other accounts that posted the same token address. */
  sameTokenOtherAccounts: number;
  now?: number;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/**
 * Rule-based candidate analyzer. Every point of score is traceable to an indicator.
 * Output is informational: `actionable` is always false and nothing here can
 * initiate a transaction.
 */
export function analyzeCandidate(input: AnalyzerInput): CandidateAnalysis {
  const now = input.now ?? Date.now();
  const text = input.post.text;
  const lower = text.toLowerCase();
  const entities = extractEntities(text);
  const indicators: RiskIndicator[] = [];
  const flag = (code: string, severity: RiskIndicator['severity'], detail: string) =>
    indicators.push({ code, severity, detail });

  const ageDays = input.account.accountCreatedAt
    ? (now - Date.parse(input.account.accountCreatedAt)) / DAY_MS
    : null;

  const dimensions: Record<AnalysisDimension, number> = {
    authenticity: scoreAuthenticity(input, flag),
    accountHistory: scoreHistory(input.account, ageDays, flag),
    postingConsistency: scoreConsistency(input.accountPosts, now, flag),
    projectMetadata: scoreMetadata(entities, input.account, flag),
    launchAnnouncement: scoreLaunch(lower),
    scamRisk: scoreScam(lower, ageDays, input, flag),
    duplicateRisk: scoreDuplicate(input, flag),
  };

  const positive =
    dimensions.authenticity * 0.25 +
    dimensions.accountHistory * 0.25 +
    dimensions.postingConsistency * 0.15 +
    dimensions.projectMetadata * 0.2 +
    dimensions.launchAnnouncement * 0.15;
  const score = clamp(positive - dimensions.scamRisk * 0.5 - dimensions.duplicateRisk * 0.3);
  const riskLevel = toRiskLevel(Math.max(dimensions.scamRisk, dimensions.duplicateRisk));

  return {
    analyzerVersion: ANALYZER_VERSION,
    score,
    riskLevel,
    recommendation: recommend(score, riskLevel),
    dimensions,
    indicators,
    projectName: entities.cashtags[0] ?? null,
    tokenAddress: entities.addresses[0] ?? null,
    actionable: false,
  };
}

/** True when the post carries a project/launch signal worth turning into a candidate. */
export const isProjectSignal = (a: CandidateAnalysis): boolean =>
  a.dimensions.launchAnnouncement >= 30 ||
  a.tokenAddress !== null ||
  (a.projectName !== null && a.dimensions.projectMetadata >= 40);

type Flag = (code: string, severity: RiskIndicator['severity'], detail: string) => void;

function scoreAuthenticity(input: AnalyzerInput, flag: Flag): number {
  const { account } = input;
  let s = 20;
  if (account.verified) s += 25;
  if (account.description.trim().length >= 20) s += 10;
  else flag('empty_bio', 'info', 'Bio akun kosong atau sangat pendek');
  if (/https?:\/\/|\.\w{2,}\b/.test(account.description)) s += 10;
  if (account.followers !== null && account.following !== null) {
    const ratio = account.followers / Math.max(1, account.following);
    if (ratio >= 1) s += 15;
    else if (ratio < 0.1 && account.following > 500) {
      flag('follow_farming', 'warn', 'Mengikuti jauh lebih banyak akun daripada pengikutnya');
    }
  }
  if (!input.duplicateOf) s += 20;
  return clamp(s);
}

function scoreHistory(account: XProfile, ageDays: number | null, flag: Flag): number {
  let s = 0;
  if (ageDays === null) {
    s += 30;
    flag('unknown_age', 'info', 'Umur akun tidak tersedia dari provider');
  } else {
    s += Math.min(60, (ageDays / FULL_AGE_DAYS) * 60);
    if (ageDays < NEW_ACCOUNT_DAYS) {
      flag('new_account', 'high', `Akun baru dibuat ${Math.max(0, Math.floor(ageDays))} hari lalu`);
    } else if (ageDays < 30) {
      flag('young_account', 'warn', `Akun berumur ${Math.floor(ageDays)} hari`);
    }
  }
  if (account.postCount === null) s += 15;
  else {
    s += Math.min(40, (account.postCount / FULL_POST_COUNT) * 40);
    if (account.postCount < 10) flag('few_posts', 'warn', `Hanya ${account.postCount} postingan`);
  }
  return clamp(s);
}

function scoreConsistency(posts: XPostData[], now: number, flag: Flag): number {
  const times = posts
    .map((p) => Date.parse(p.postedAt))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (times.length < 2) return 40;
  const recent = times.filter((t) => now - t <= CONSISTENCY_WINDOW_DAYS * DAY_MS);
  const activeDays = new Set(recent.map((t) => Math.floor(t / DAY_MS))).size;
  let s = Math.min(80, (activeDays / 10) * 80) + 20;
  for (let i = 0; i + BURST_POSTS - 1 < times.length; i++) {
    if (times[i + BURST_POSTS - 1]! - times[i]! <= BURST_WINDOW_MS) {
      flag('posting_burst', 'warn', `${BURST_POSTS}+ postingan dalam 1 jam (pola bot/spam)`);
      s -= 30;
      break;
    }
  }
  return clamp(s);
}

function scoreMetadata(
  entities: ReturnType<typeof extractEntities>,
  account: XProfile,
  flag: Flag,
): number {
  let s = 0;
  if (entities.addresses.length > 0) s += 35;
  if (entities.addresses.length > 1) {
    flag('multiple_addresses', 'warn', 'Lebih dari satu alamat kontrak di satu postingan');
  }
  if (entities.cashtags.length > 0) s += 25;
  if (entities.urls.length > 0) s += 20;
  if (/https?:\/\/|\.\w{2,}\b/.test(account.description)) s += 20;
  return clamp(s);
}

function scoreLaunch(lower: string): number {
  const hits = LAUNCH_TERMS.filter((t) => containsTerm(lower, t)).length;
  return clamp(hits === 0 ? 0 : 40 + hits * 20);
}

function scoreScam(
  lower: string,
  ageDays: number | null,
  input: AnalyzerInput,
  flag: Flag,
): number {
  let s = 0;
  const seen = new Set<string>();
  for (const [term, weight, detail] of SCAM_TERMS) {
    if (containsTerm(lower, term) && !seen.has(detail)) {
      seen.add(detail);
      s += weight;
      flag('scam_phrase', weight >= 30 ? 'high' : 'warn', `${detail}: "${term}"`);
    }
  }
  if (ageDays !== null && ageDays < NEW_ACCOUNT_DAYS) s += 20;
  const words = stripNoise(input.post.text).trim().split(/\s+/).filter(Boolean).length;
  if (words < 4 && extractEntities(input.post.text).addresses.length > 0) {
    flag('bare_address', 'warn', 'Postingan hanya berisi alamat kontrak tanpa konteks');
    s += 10;
  }
  if (input.duplicateOf) s += 25;
  return clamp(s);
}

function scoreDuplicate(input: AnalyzerInput, flag: Flag): number {
  let s = 0;
  if (input.duplicateContentCount > 0) {
    s += Math.min(60, 30 + input.duplicateContentCount * 10);
    flag(
      'duplicate_content',
      'warn',
      `Isi identik dengan ${input.duplicateContentCount} postingan lain`,
    );
  }
  if (input.duplicateOf) {
    s += 50;
    const why =
      input.duplicateOf.reason === 'same_display_name' ? 'nama tampilan sama' : 'username mirip';
    flag('impersonation', 'high', `Kemungkinan meniru @${input.duplicateOf.username} (${why})`);
  }
  if (input.sameTokenOtherAccounts > 0) {
    s += Math.min(30, input.sameTokenOtherAccounts * 10);
    flag(
      'shared_token',
      'info',
      `Alamat token yang sama diposting ${input.sameTokenOtherAccounts} akun lain`,
    );
  }
  return clamp(s);
}

function toRiskLevel(risk: number): RiskLevel {
  if (risk >= 75) return 'critical';
  if (risk >= 50) return 'high';
  if (risk >= 25) return 'medium';
  return 'low';
}

function recommend(score: number, risk: RiskLevel): Recommendation {
  if (risk === 'critical') return 'ignore';
  if (score >= 60 && (risk === 'low' || risk === 'medium')) return 'review';
  if (score >= 35) return 'watch';
  return 'ignore';
}
