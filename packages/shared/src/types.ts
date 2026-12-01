export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type ServiceState = 'up' | 'down' | 'disabled';

export interface HealthReport {
  status: 'ok' | 'degraded';
  service: string;
  uptimeSeconds: number;
  checks: Record<string, ServiceState>;
}

export type AgentState = 'running' | 'paused' | 'offline' | 'unknown';

export interface AgentStatus {
  state: AgentState;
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
  updatedAt: string;
}

export interface LogEntry {
  id: string;
  level: LogLevel;
  source: string;
  message: string;
  context: unknown;
  createdAt: string;
}

export type CandidateStatus = 'new' | 'reviewing' | 'accepted' | 'rejected';

export type TxStatus = 'pending' | 'confirmed' | 'failed';

export interface TransactionRecord {
  id: string;
  hash: string;
  chainId: number;
  kind: string;
  status: TxStatus;
  walletAddress: string;
  blockNumber: number | null;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

/** Event names shared by API, worker and web over Socket.IO / Redis pub-sub. */
export const EVENTS = {
  agentStatus: 'agent:status',
  log: 'log:entry',
  scanner: 'scanner:update',
} as const;

export const REDIS_KEYS = {
  heartbeat: 'agen-007:worker:heartbeat',
  events: 'agen-007:events',
  scannerState: 'agen-007:scanner:state',
  scanLock: 'agen-007:scanner:lock',
} as const;

export const QUEUE_NAME = 'agen-007-tasks';

export const JOB_NAMES = {
  ping: 'system:ping',
  scan: 'x:scan',
} as const;

export const SCAN_SCHEDULER_ID = 'x-scan-schedule';
