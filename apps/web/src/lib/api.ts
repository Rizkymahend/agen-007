export interface ApiError {
  code: string;
  message: string;
}

interface Envelope<T> {
  success: boolean;
  data: T | null;
  error: ApiError | null;
  meta?: { total: number; limit: number; offset: number };
}

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Fetch wrapper: same-origin cookies, CSRF header, unwraps the API envelope. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-agen-007': '1', ...init.headers },
    });
  } catch {
    throw new RequestError(0, 'NETWORK', 'Tidak dapat terhubung ke API');
  }
  const body = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!response.ok || !body?.success) {
    throw new RequestError(
      response.status,
      body?.error?.code ?? 'UNKNOWN',
      body?.error?.message ?? `Permintaan gagal (${response.status})`,
    );
  }
  return body.data as T;
}

export const send = <T>(path: string, method: string, payload?: unknown) =>
  api<T>(path, { method, body: payload === undefined ? undefined : JSON.stringify(payload) });

export type ServiceState = 'up' | 'down' | 'disabled';

export interface HealthReport {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  checks: Record<string, ServiceState>;
}

export interface AgentStatus {
  state: 'running' | 'paused' | 'offline' | 'unknown';
  enabled: boolean;
  lastHeartbeatAt: string | null;
  workerVersion: string | null;
}

export interface AgentSettings {
  agentEnabled: boolean;
  pollIntervalSeconds: number;
  maxGasGwei: number | null;
  notes: string;
}

export interface WalletEntry {
  id: string;
  label: string;
  address: string;
  watchOnly: boolean;
  createdAt: string;
}

export interface LogEntry {
  id: string;
  level: string;
  source: string;
  message: string;
  createdAt: string;
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface CandidateSummary {
  id: string;
  projectName: string | null;
  tokenAddress: string | null;
  score: number;
  riskLevel: RiskLevel;
  recommendation: 'review' | 'watch' | 'ignore';
  status: 'new' | 'reviewing' | 'accepted' | 'rejected';
  accountUsername: string;
  accountFollowers: number | null;
  postExcerpt: string;
  provider: string;
  createdAt: string;
}

export interface RiskIndicator {
  code: string;
  severity: 'info' | 'warn' | 'high';
  detail: string;
}

export interface CandidateDetail extends CandidateSummary {
  analysis: {
    analyzerVersion: string;
    dimensions: Record<string, number>;
    indicators: RiskIndicator[];
    actionable: false;
  };
  account: {
    username: string;
    displayName: string;
    description: string;
    followers: number | null;
    following: number | null;
    postCount: number | null;
    accountCreatedAt: string | null;
    verified: boolean | null;
    profileUrl: string;
    duplicateOfId: string | null;
  };
  post: {
    text: string;
    lang: string;
    postedAt: string;
    url: string;
    metrics: Record<string, number | null> | null;
    duplicateOfId: string | null;
  };
  source: { provider: string; providerKind: string; fetchedAt: string; url: string };
  reviews: Array<{ id: string; decision: string; note: string; createdAt: string }>;
}

export interface ScanSession {
  id: string;
  status: 'running' | 'completed' | 'partial' | 'failed' | 'skipped';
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

export interface XSource {
  id: string;
  name: string;
  kind: 'official' | 'third_party';
  status: string;
  lastError: string | null;
  lastCheckedAt: string | null;
  rateLimitResetAt: string | null;
  requestsOk: number;
  requestsFailed: number;
}

export interface ScannerStatus {
  state: 'scanning' | 'idle' | 'disabled' | 'no_provider' | 'offline';
  lastScan: ScanSession | null;
  nextScanAt: string | null;
  totalCandidates: number;
  providers: XSource[];
}

export interface ScannerFilters {
  scannerEnabled: boolean;
  keywords: string[];
  excludedKeywords: string[];
  monitoredAccounts: string[];
  excludedAccounts: string[];
  languages: string[];
  minFollowers: number | null;
  maxFollowers: number | null;
  minAccountAgeDays: number | null;
  minPosts: number | null;
  scanIntervalSeconds: number;
  dedupeEnabled: boolean;
}

export interface TransactionRecord {
  id: string;
  hash: string;
  kind: string;
  status: string;
  walletAddress: string;
  createdAt: string;
}

export interface Integrations {
  rpc: { configured: boolean; chainId: number | null };
  montra: { configured: boolean; factoryAddress: string | null };
  x: { configured: boolean; providers: string[] };
}

export interface NativeBalance {
  address: string;
  chainId: number;
  blockNumber: number;
  formatted: string;
}
