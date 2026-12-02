import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Repositories } from '@agen-007/database';
import { JOB_NAMES, REDIS_KEYS, type ScannerState, type ScannerStatus } from '@agen-007/shared';

const MANUAL_SCAN_WINDOW_MS = 60_000;
const JOB_RETENTION = 100;

export interface ScannerService {
  status(): Promise<ScannerStatus>;
  /** Queues a manual scan. At most one per minute; returns false when one is already queued. */
  trigger(): Promise<{ queued: boolean }>;
  /** Queues an AI analysis for one candidate (deduplicated per candidate per minute). */
  analyzeCandidate(candidateId: string): Promise<{ queued: boolean }>;
}

export class ScannerUnavailableError extends Error {
  override name = 'ScannerUnavailableError';
}

/** Reads scanner state written by the worker; reports `offline` when the worker is not publishing. */
export function createScannerService(
  redis: Redis,
  queue: Queue,
  repos: Repositories,
): ScannerService {
  return {
    async status() {
      const [sessions, totalCandidates, providers] = await Promise.all([
        repos.scanner.listSessions(1),
        repos.candidates.count(),
        repos.x.listSources(),
      ]);
      let state: ScannerState = 'offline';
      let nextScanAt: string | null = null;
      if (redis.status === 'ready') {
        const raw = await redis.get(REDIS_KEYS.scannerState);
        if (raw) {
          const snapshot = JSON.parse(raw) as { state: ScannerState; nextScanAt: string | null };
          state = snapshot.state;
          nextScanAt = snapshot.nextScanAt;
        }
      }
      return { state, nextScanAt, lastScan: sessions[0] ?? null, totalCandidates, providers };
    },
    async trigger() {
      if (redis.status !== 'ready') throw new ScannerUnavailableError('Redis tidak tersedia');
      const jobId = `manual-scan-${Math.floor(Date.now() / MANUAL_SCAN_WINDOW_MS)}`;
      const existing = await queue.getJob(jobId);
      if (existing) return { queued: false };
      await queue.add(
        JOB_NAMES.scan,
        { trigger: 'manual' },
        { jobId, removeOnComplete: JOB_RETENTION, removeOnFail: JOB_RETENTION },
      );
      return { queued: true };
    },
    async analyzeCandidate(candidateId) {
      if (redis.status !== 'ready') throw new ScannerUnavailableError('Redis tidak tersedia');
      const jobId = `ai-manual-${candidateId}-${Math.floor(Date.now() / MANUAL_SCAN_WINDOW_MS)}`;
      if (await queue.getJob(jobId)) return { queued: false };
      await queue.add(
        JOB_NAMES.aiAnalyze,
        { candidateId },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 30_000 },
          removeOnComplete: JOB_RETENTION,
          removeOnFail: JOB_RETENTION,
        },
      );
      return { queued: true };
    },
  };
}
