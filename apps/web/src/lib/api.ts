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

// Shared API shapes come from @agen-007/shared so web and server cannot drift apart.
// `export type` is erased at build time: nothing from shared (pino, zod) reaches the bundle.
export type {
  AgentSettings,
  AgentStatus,
  CandidateDetail,
  CandidateSummary,
  HealthReport,
  LogEntry,
  RiskIndicator,
  RiskLevel,
  ScanSessionRecord as ScanSession,
  ScannerFilters,
  ScannerStatus,
  ServiceState,
  TransactionRecord,
  WalletEntry,
  XSourceRecord as XSource,
} from '@agen-007/shared';

// Web-only response shapes (composed in API routes, not shared domain types).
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
