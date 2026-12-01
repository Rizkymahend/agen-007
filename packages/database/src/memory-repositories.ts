import { randomUUID } from 'node:crypto';
import type { AgentSettings, LogEntry, WalletEntry } from '@agen-007/shared';
import { createMemoryXRepositories } from './memory-x.js';
import { DEFAULT_SETTINGS, DuplicateError, type Repositories } from './repositories.js';

/** In-memory implementation for tests. Starts empty - no seeded data. */
export function createMemoryRepositories(): Repositories {
  let settings: AgentSettings = { ...DEFAULT_SETTINGS };
  let wallets: WalletEntry[] = [];
  let logs: LogEntry[] = [];

  return {
    ...createMemoryXRepositories(),
    settings: {
      get: async () => ({ ...settings }),
      update: async (next) => {
        settings = { ...next };
        return { ...settings };
      },
    },
    wallets: {
      list: async () => wallets.map((w) => ({ ...w })),
      create: async ({ label, address }) => {
        if (wallets.some((w) => w.address === address)) {
          throw new DuplicateError('Wallet address already registered');
        }
        const now = new Date().toISOString();
        const entry: WalletEntry = {
          id: randomUUID(),
          label,
          address,
          watchOnly: true,
          createdAt: now,
          updatedAt: now,
        };
        wallets = [...wallets, entry];
        return { ...entry };
      },
      rename: async (id, label) => {
        const found = wallets.find((w) => w.id === id);
        if (!found) return null;
        const updated = { ...found, label, updatedAt: new Date().toISOString() };
        wallets = wallets.map((w) => (w.id === id ? updated : w));
        return { ...updated };
      },
      remove: async (id) => {
        const before = wallets.length;
        wallets = wallets.filter((w) => w.id !== id);
        return wallets.length < before;
      },
    },
    logs: {
      list: async ({ limit, offset, level }) => {
        const filtered = logs.filter((l) => !level || l.level === level).reverse();
        return { items: filtered.slice(offset, offset + limit), total: filtered.length };
      },
      append: async ({ level, source, message, context }) => {
        const entry: LogEntry = {
          id: randomUUID(),
          level,
          source,
          message,
          context: context ?? null,
          createdAt: new Date().toISOString(),
        };
        logs = [...logs, entry];
        return entry;
      },
      prune: async (before) => {
        const kept = logs.filter((l) => Date.parse(l.createdAt) >= before.getTime());
        const removed = logs.length - kept.length;
        logs = kept;
        return removed;
      },
    },
    transactions: { list: async () => ({ items: [], total: 0 }) },
    ping: async () => true,
    close: async () => undefined,
  };
}
