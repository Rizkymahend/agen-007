import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { createMemoryRepositories } from '@agen-007/database';
import {
  DEFAULT_SCANNER_FILTERS,
  JOB_NAMES,
  REDIS_KEYS,
  SCAN_SCHEDULER_ID,
  createLogger,
} from '@agen-007/shared';
import { ProviderRegistry, type XProvider } from '@agen-007/x-connectors';
import { ScannerUnavailableError, createScannerService } from '../apps/api/src/services/scanner.js';
import { createScanScheduler } from '../apps/worker/src/scanner/scheduler.js';

function fakeRedis(status = 'ready') {
  const store = new Map<string, string>();
  const redis = {
    status,
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => {
      store.set(k, v);
      return 'OK';
    },
  } as unknown as Redis;
  return { redis, store };
}

function fakeQueue() {
  const jobs = new Map<string, { name: string; data: unknown }>();
  const schedulers = new Map<string, { every: number }>();
  const queue = {
    getJob: async (id: string) => jobs.get(id),
    add: async (name: string, data: unknown, opts: { jobId: string }) => {
      jobs.set(opts.jobId, { name, data });
    },
    upsertJobScheduler: async (id: string, repeat: { every: number }) => {
      schedulers.set(id, repeat);
    },
    removeJobScheduler: async (id: string) => schedulers.delete(id),
    getJobScheduler: async (id: string) =>
      schedulers.has(id) ? { next: Date.parse('2026-12-02T12:15:00Z') } : undefined,
  } as unknown as Queue;
  return { queue, jobs, schedulers };
}

const provider = { name: 'x-api-v2', kind: 'official' } as XProvider;
const logger = createLogger('test', 'silent');

describe('API scanner service', () => {
  it('reports offline when the worker has not published state', async () => {
    const service = createScannerService(
      fakeRedis().redis,
      fakeQueue().queue,
      createMemoryRepositories(),
    );
    expect(await service.status()).toMatchObject({
      state: 'offline',
      nextScanAt: null,
      lastScan: null,
    });
  });

  it('reads worker state and queues at most one manual scan per minute', async () => {
    const { redis, store } = fakeRedis();
    store.set(
      REDIS_KEYS.scannerState,
      JSON.stringify({ state: 'idle', nextScanAt: '2026-12-02T12:15:00.000Z' }),
    );
    const { queue, jobs } = fakeQueue();
    const service = createScannerService(redis, queue, createMemoryRepositories());

    expect(await service.status()).toMatchObject({
      state: 'idle',
      nextScanAt: '2026-12-02T12:15:00.000Z',
    });
    expect(await service.trigger()).toEqual({ queued: true });
    expect(await service.trigger()).toEqual({ queued: false });
    expect([...jobs.values()][0]).toEqual({ name: JOB_NAMES.scan, data: { trigger: 'manual' } });
  });

  it('refuses to queue when Redis is down', async () => {
    const service = createScannerService(
      fakeRedis('reconnecting').redis,
      fakeQueue().queue,
      createMemoryRepositories(),
    );
    await expect(service.trigger()).rejects.toBeInstanceOf(ScannerUnavailableError);
  });
});

describe('worker scan scheduler', () => {
  const read = (store: Map<string, string>) => JSON.parse(store.get(REDIS_KEYS.scannerState)!);

  it('schedules scans only when enabled and a provider exists', async () => {
    const repos = createMemoryRepositories();
    const { redis, store } = fakeRedis();
    const { queue, schedulers } = fakeQueue();
    const scheduler = createScanScheduler({
      queue,
      redis,
      repos,
      logger,
      registry: new ProviderRegistry([provider]),
    });

    await scheduler.sync();
    expect(schedulers.size).toBe(0);
    expect(read(store)).toMatchObject({ state: 'disabled', nextScanAt: null });

    await repos.scanner.updateFilters({
      ...DEFAULT_SCANNER_FILTERS,
      scannerEnabled: true,
      scanIntervalSeconds: 300,
    });
    await scheduler.sync();
    expect(schedulers.get(SCAN_SCHEDULER_ID)).toEqual({ every: 300_000 });
    expect(read(store)).toMatchObject({ state: 'idle', nextScanAt: '2026-12-02T12:15:00.000Z' });

    await scheduler.setScanning(true);
    expect(read(store).state).toBe('scanning');
    await scheduler.setScanning(false);

    await repos.scanner.updateFilters({ ...DEFAULT_SCANNER_FILTERS, scannerEnabled: false });
    await scheduler.sync();
    expect(schedulers.size).toBe(0);
  });

  it('reports no_provider when no credentials are configured', async () => {
    const repos = createMemoryRepositories();
    await repos.scanner.updateFilters({ ...DEFAULT_SCANNER_FILTERS, scannerEnabled: true });
    const { redis, store } = fakeRedis();
    const scheduler = createScanScheduler({
      queue: fakeQueue().queue,
      redis,
      repos,
      logger,
      registry: new ProviderRegistry([]),
    });
    await scheduler.sync();
    expect(read(store).state).toBe('no_provider');
  });
});
