import type {
  AgentSettings,
  LogEntry,
  LogLevel,
  Page,
  TransactionRecord,
  WalletEntry,
} from '@agen-007/shared';
import type { XRepositories } from './x-repositories.js';

export interface PageQuery {
  limit: number;
  offset: number;
}

export interface NewLogEntry {
  level: LogLevel;
  source: string;
  message: string;
  context?: unknown;
}

export const DEFAULT_SETTINGS: Readonly<AgentSettings> = Object.freeze({
  agentEnabled: false,
  pollIntervalSeconds: 30,
  maxGasGwei: null,
  notes: '',
});

export interface Repositories extends XRepositories {
  settings: {
    get(): Promise<AgentSettings>;
    update(next: AgentSettings): Promise<AgentSettings>;
  };
  wallets: {
    list(): Promise<WalletEntry[]>;
    create(input: { label: string; address: string }): Promise<WalletEntry>;
    rename(id: string, label: string): Promise<WalletEntry | null>;
    remove(id: string): Promise<boolean>;
  };
  logs: {
    list(query: PageQuery & { level?: LogLevel }): Promise<Page<LogEntry>>;
    append(entry: NewLogEntry): Promise<LogEntry>;
    /** Deletes log entries older than `before`. Returns how many were removed. */
    prune(before: Date): Promise<number>;
  };
  transactions: {
    list(query: PageQuery & { wallet?: string }): Promise<Page<TransactionRecord>>;
  };
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

/** Thrown when a unique constraint (e.g. wallet address) is violated. */
export class DuplicateError extends Error {
  override name = 'DuplicateError';
}

/**
 * Narrow, per-module views of the repository bundle. New modules (wallet, accounting) should
 * depend on the slice they need instead of the whole `Repositories` object.
 */
export type SettingsRepository = Repositories['settings'];
export type WalletRegistryRepository = Repositories['wallets'];
export type LogRepository = Repositories['logs'];
export type TransactionRepository = Repositories['transactions'];
export type ScannerRepository = XRepositories['scanner'];
export type XDataRepository = XRepositories['x'];
export type CandidateRepository = XRepositories['candidates'];
