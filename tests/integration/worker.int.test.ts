import { fork } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaRepositories } from '@agen-007/database';
import {
  DEFAULT_SCANNER_FILTERS,
  JOB_NAMES,
  SCAN_SCHEDULER_ID,
  createLogger,
} from '@agen-007/shared';
import { ProviderRegistry } from '@agen-007/x-connectors';
import { createScannerService } from '../../apps/api/src/services/scanner.js';
import { createScanScheduler } from '../../apps/worker/src/scanner/scheduler.js';
import { flushTestRedis, integrationEnv, resetTestSchema } from './env.js';

const { databaseUrl, redisUrl } = integrationEnv();
const QUEUE = 'agen007-integration';
const logger = createLogger('integration', 'silent');
const repos = createPrismaRepositories(databaseUrl);
const open: Array<{ close(): Promise<unknown> }> = [];
const connection = () => {
  const c = new Redis(redisUrl, { maxRetriesPerRequest: null });
  open.push({ close: async () => c.disconnect() });
  return c;
};

beforeEach(async () => {
  await resetTestSchema(databaseUrl);
  await flushTestRedis(redisUrl);
});
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});
afterAll(() => repos.close());

describe('BullMQ on real Redis', () => {
  it('persists jobs added while no worker runs and processes them after a (re)start', async () => {
    const queue = new Queue(QUEUE, { connection: connection() });
    open.push(queue);
    await queue.add(JOB_NAMES.scan, { trigger: 'manual' }, { jobId: 'persisted-1' });

    // A fresh Queue instance (as after a restart) still sees the waiting job in Redis.
    const reopened = new Queue(QUEUE, { connection: connection() });
    open.push(reopened);
    expect(await reopened.getJobState('persisted-1')).toBe('waiting');

    const processed: string[] = [];
    const worker = new Worker(QUEUE, async (job) => void processed.push(job.id!), {
      connection: connection(),
    });
    open.push(worker);
    await new Promise<void>((resolve) => worker.on('completed', () => resolve()));
    expect(processed).toEqual(['persisted-1']);
  });

  it('prevents duplicate manual scans within the same minute', async () => {
    const redis = connection();
    await new Promise((r) => redis.once('ready', r));
    const queue = new Queue(QUEUE, { connection: connection() });
    open.push(queue);
    const service = createScannerService(redis, queue, repos);
    expect(await service.trigger()).toEqual({ queued: true });
    expect(await service.trigger()).toEqual({ queued: false });
    expect((await queue.getJobCounts('waiting')).waiting).toBe(1);
  });

  it('stores the scan schedule in Redis so it survives a worker restart', async () => {
    await repos.scanner.updateFilters({
      ...DEFAULT_SCANNER_FILTERS,
      scannerEnabled: true,
      scanIntervalSeconds: 120,
    });
    const redis = connection();
    await new Promise((r) => redis.once('ready', r));
    const queue = new Queue(QUEUE, { connection: redis });
    open.push(queue);
    const registry = new ProviderRegistry([{ name: 'p', kind: 'official' } as never]);
    await createScanScheduler({ queue, redis, repos, registry, logger }).sync();

    const afterRestart = new Queue(QUEUE, { connection: connection() });
    open.push(afterRestart);
    const scheduler = await afterRestart.getJobScheduler(SCAN_SCHEDULER_ID);
    expect(scheduler?.every).toBe(120_000);
    expect(scheduler?.next).toBeGreaterThan(Date.now() - 1000);
  });
});

describe('real worker process', () => {
  const entry = 'apps/worker/dist/main.js';

  it('starts healthy against Postgres + Redis and shuts down cleanly', async () => {
    expect(existsSync(entry), 'jalankan npm run build dulu').toBe(true);
    // Preload lets the test trigger the SIGTERM handler over IPC (Windows has no POSIX signals).
    const preload = join(tmpdir(), 'agen007-ipc-shutdown.mjs');
    writeFileSync(
      preload,
      "process.on('message', (m) => m === 'shutdown' && process.emit('SIGTERM'));\n",
    );
    const child = fork(entry, [], {
      execArgv: ['--import', pathToFileURL(preload).href],
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        WORKER_HEALTH_PORT: '4199',
        X_BEARER_TOKEN: '',
        X_PROVIDER_BASE_URL: '',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let output = '';
    child.stdout!.on('data', (d) => (output += d));
    child.stderr!.on('data', (d) => (output += d));

    type Health = { status: string; checks: Record<string, string> };
    let health: Health | null = null;
    for (let i = 0; i < 40 && health?.status !== 'ok'; i++) {
      await new Promise((r) => setTimeout(r, 500));
      health = await fetch('http://127.0.0.1:4199/health')
        .then((r) => r.json() as Promise<Health>)
        .catch(() => null);
    }
    expect(health).toMatchObject({ status: 'ok', checks: { redis: 'up', database: 'up' } });

    const exitCode = new Promise<number | null>((resolve) => child.on('exit', resolve));
    child.send('shutdown');
    expect(await exitCode).toBe(0);
    expect(output).toContain('shutdown complete');
    const logs = await repos.logs.list({ limit: 10, offset: 0 });
    expect(logs.items.map((l) => l.message)).toEqual(
      expect.arrayContaining(['Worker dimulai', 'Worker berhenti']),
    );
  });
});
