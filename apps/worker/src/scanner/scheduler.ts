import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Repositories } from '@agen-007/database';
import {
  JOB_NAMES,
  REDIS_KEYS,
  SCAN_SCHEDULER_ID,
  type Logger,
  type ScannerState,
} from '@agen-007/shared';
import type { ProviderRegistry } from '@agen-007/x-connectors';

export const STATE_TTL_SECONDS = 120;
const JOB_RETENTION = 100;

export interface ScannerStateSnapshot {
  state: ScannerState;
  nextScanAt: string | null;
  updatedAt: string;
}

interface SchedulerDeps {
  queue: Queue;
  redis: Redis;
  repos: Repositories;
  registry: ProviderRegistry;
  logger: Logger;
}

/**
 * Keeps the BullMQ job scheduler in sync with the stored filters and publishes the
 * scanner state to Redis for the API. Scheduling lives in Redis, so scans continue
 * whether or not a dashboard is open.
 */
export function createScanScheduler(deps: SchedulerDeps) {
  let appliedKey: string | null = null;
  let scanning = false;
  let inFlight: Promise<void> | null = null;

  const writeState = async (state: ScannerState, nextScanAt: string | null) => {
    const snapshot: ScannerStateSnapshot = {
      state,
      nextScanAt,
      updatedAt: new Date().toISOString(),
    };
    await deps.redis.set(
      REDIS_KEYS.scannerState,
      JSON.stringify(snapshot),
      'EX',
      STATE_TTL_SECONDS,
    );
  };

  async function doSync(): Promise<void> {
    // BullMQ commands queue forever while Redis is down; skip instead of piling up calls.
    if (deps.redis.status !== 'ready') return;
    const filters = await deps.repos.scanner.getFilters();
    const runnable = filters.scannerEnabled && deps.registry.size > 0;
    const key = runnable ? `on:${filters.scanIntervalSeconds}` : 'off';

    if (key !== appliedKey) {
      if (runnable) {
        await deps.queue.upsertJobScheduler(
          SCAN_SCHEDULER_ID,
          { every: filters.scanIntervalSeconds * 1000 },
          {
            name: JOB_NAMES.scan,
            data: { trigger: 'schedule' },
            opts: { removeOnComplete: JOB_RETENTION, removeOnFail: JOB_RETENTION },
          },
        );
      } else {
        await deps.queue.removeJobScheduler(SCAN_SCHEDULER_ID);
      }
      deps.logger.info({ schedule: key }, 'scan schedule synced');
      appliedKey = key;
    }

    const scheduler = runnable ? await deps.queue.getJobScheduler(SCAN_SCHEDULER_ID) : null;
    const nextScanAt = scheduler?.next ? new Date(scheduler.next).toISOString() : null;
    const state: ScannerState = scanning
      ? 'scanning'
      : deps.registry.size === 0
        ? 'no_provider'
        : filters.scannerEnabled
          ? 'idle'
          : 'disabled';
    await writeState(state, nextScanAt);
  }

  /** Coalesces overlapping calls (timer + scan start/end) into one in-flight sync. */
  function sync(): Promise<void> {
    inFlight ??= doSync().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    sync,
    async setScanning(value: boolean) {
      scanning = value;
      await sync().catch((error: unknown) =>
        deps.logger.warn({ err: error }, 'scanner sync failed'),
      );
    },
  };
}
