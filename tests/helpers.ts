import { randomBytes, scryptSync } from 'node:crypto';
import { loadConfig } from '@agen-007/config';
import { createMemoryRepositories } from '@agen-007/database';
import { createLogger } from '@agen-007/shared';
import { createApp } from '../apps/api/src/app.js';
import { SessionManager } from '../apps/api/src/auth.js';
import type { AppDeps } from '../apps/api/src/deps.js';

export const TEST_PASSWORD = 'correct-horse-battery';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}

export function baseEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    DASHBOARD_PASSWORD_HASH: hashPassword(TEST_PASSWORD),
    SESSION_SECRET: 'x'.repeat(48),
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
    REDIS_URL: 'redis://127.0.0.1:6379',
    ...overrides,
  };
}

export function buildTestApp(overrides: Partial<AppDeps> = {}) {
  const config = loadConfig(baseEnv());
  const repos = createMemoryRepositories();
  const deps: AppDeps = {
    config,
    logger: createLogger('test', 'silent'),
    repos,
    sessions: new SessionManager(config.auth.sessionSecret, config.auth.sessionTtlMs),
    probes: { database: async () => true, redis: async () => false, rpc: async () => 'disabled' },
    agentStatus: async () => ({
      state: 'offline',
      enabled: false,
      lastHeartbeatAt: null,
      workerVersion: null,
    }),
    chain: null,
    scanner: {
      status: async () => ({
        state: 'offline',
        nextScanAt: null,
        lastScan: null,
        totalCandidates: await repos.candidates.count(),
        providers: [],
      }),
      trigger: async () => ({ queued: true }),
      analyzeCandidate: async () => ({ queued: true }),
    },
    startedAt: Date.now(),
    ...overrides,
  };
  return { app: createApp(deps), deps };
}
