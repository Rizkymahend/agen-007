import type { ProviderStatus } from '@agen-007/shared';
import { AuthError, RateLimitError, type XProvider } from './provider.js';

const FAILURES_BEFORE_DOWN = 3;
const DOWN_COOLDOWN_MS = 5 * 60_000;
const AUTH_COOLDOWN_MS = 60 * 60_000;

export interface ProviderHealth {
  name: string;
  kind: XProvider['kind'];
  status: ProviderStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  rateLimitResetAt: string | null;
  requestsOk: number;
  requestsFailed: number;
}

interface Entry {
  provider: XProvider;
  health: ProviderHealth;
  consecutiveFailures: number;
  unavailableUntil: number;
}

export class NoProviderAvailableError extends Error {
  override name = 'NoProviderAvailableError';
}

/**
 * Ordered provider pool with passive health tracking. Calls go to the first
 * available provider; rate-limited or failing providers are skipped until
 * their reset/cooldown passes, and the next one is tried.
 */
export class ProviderRegistry {
  private readonly entries: Entry[];

  constructor(
    providers: XProvider[],
    private readonly now: () => number = Date.now,
  ) {
    this.entries = providers.map((provider) => ({
      provider,
      consecutiveFailures: 0,
      unavailableUntil: 0,
      health: {
        name: provider.name,
        kind: provider.kind,
        status: 'up',
        lastError: null,
        lastCheckedAt: null,
        rateLimitResetAt: null,
        requestsOk: 0,
        requestsFailed: 0,
      },
    }));
  }

  get size(): number {
    return this.entries.length;
  }

  available(): XProvider[] {
    const now = this.now();
    return this.entries.filter((e) => e.unavailableUntil <= now).map((e) => e.provider);
  }

  /**
   * Re-applies persisted health after a restart so a provider that was rate-limited
   * before the restart is not hammered again before its reset time.
   */
  restore(saved: Array<Omit<ProviderHealth, 'kind'>>): void {
    const now = this.now();
    for (const entry of this.entries) {
      const record = saved.find((s) => s.name === entry.health.name);
      if (!record) continue;
      entry.health = { ...entry.health, ...record, kind: entry.health.kind };
      const resetAt = record.rateLimitResetAt ? Date.parse(record.rateLimitResetAt) : 0;
      if (record.status === 'rate_limited' && resetAt > now) entry.unavailableUntil = resetAt;
      else if (record.status === 'rate_limited')
        entry.health = { ...entry.health, status: 'up', rateLimitResetAt: null };
    }
  }

  /** Marks a provider exhausted when a successful response reports zero remaining quota. */
  markExhausted(name: string, resetAt: Date): void {
    const entry = this.entries.find((e) => e.health.name === name);
    if (!entry || resetAt.getTime() <= this.now()) return;
    entry.unavailableUntil = resetAt.getTime();
    entry.health = {
      ...entry.health,
      status: 'rate_limited',
      rateLimitResetAt: resetAt.toISOString(),
    };
  }

  snapshot(): ProviderHealth[] {
    return this.entries.map((e) => ({ ...e.health }));
  }

  /** Runs `fn` on the first available provider, falling through on rate limits and errors. */
  async run<T>(
    fn: (provider: XProvider) => Promise<T>,
  ): Promise<{ result: T; provider: XProvider }> {
    const candidates = this.entries.filter((e) => e.unavailableUntil <= this.now());
    if (candidates.length === 0) {
      throw new NoProviderAvailableError('Tidak ada provider X yang tersedia saat ini');
    }
    let lastError: unknown = null;
    for (const entry of candidates) {
      try {
        const result = await fn(entry.provider);
        this.recordSuccess(entry);
        return { result, provider: entry.provider };
      } catch (error) {
        this.recordFailure(entry, error);
        lastError = error;
      }
    }
    throw lastError;
  }

  private recordSuccess(entry: Entry): void {
    entry.consecutiveFailures = 0;
    entry.unavailableUntil = 0;
    entry.health = {
      ...entry.health,
      status: 'up',
      lastError: null,
      rateLimitResetAt: null,
      lastCheckedAt: new Date(this.now()).toISOString(),
      requestsOk: entry.health.requestsOk + 1,
    };
  }

  private recordFailure(entry: Entry, error: unknown): void {
    const now = this.now();
    entry.consecutiveFailures += 1;
    let status: ProviderStatus = 'degraded';
    let rateLimitResetAt: string | null = null;

    if (error instanceof RateLimitError) {
      status = 'rate_limited';
      entry.unavailableUntil = error.resetAt.getTime();
      rateLimitResetAt = error.resetAt.toISOString();
    } else if (error instanceof AuthError) {
      status = 'down';
      entry.unavailableUntil = now + AUTH_COOLDOWN_MS;
    } else if (entry.consecutiveFailures >= FAILURES_BEFORE_DOWN) {
      status = 'down';
      entry.unavailableUntil = now + DOWN_COOLDOWN_MS;
    }

    entry.health = {
      ...entry.health,
      status,
      rateLimitResetAt,
      lastError: error instanceof Error ? error.message : String(error),
      lastCheckedAt: new Date(now).toISOString(),
      requestsFailed: entry.health.requestsFailed + 1,
    };
  }
}
