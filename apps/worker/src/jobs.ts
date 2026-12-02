import type { Job } from 'bullmq';
import { JOB_NAMES, type Logger, type ScanSessionRecord } from '@agen-007/shared';

export { JOB_NAMES };

export interface JobHandlers {
  scan(trigger: 'schedule' | 'manual'): Promise<ScanSessionRecord>;
  aiAnalyze?(candidateId: string): Promise<string>;
}

/** Job router. Scan jobs only read public data and score it; none move funds. */
export function createProcessor(logger: Logger, handlers: JobHandlers) {
  return async (job: Job): Promise<unknown> => {
    switch (job.name) {
      case JOB_NAMES.ping:
        logger.debug({ jobId: job.id }, 'ping job');
        return { pong: true, at: new Date().toISOString() };
      case JOB_NAMES.scan: {
        const trigger =
          (job.data as { trigger?: string })?.trigger === 'manual' ? 'manual' : 'schedule';
        const session = await handlers.scan(trigger);
        return { sessionId: session.id, status: session.status };
      }
      case JOB_NAMES.aiAnalyze: {
        const candidateId = (job.data as { candidateId?: unknown })?.candidateId;
        if (typeof candidateId !== 'string') throw new Error('ai:analyze job without candidateId');
        if (!handlers.aiAnalyze) return { outcome: 'ai_disabled' };
        return { outcome: await handlers.aiAnalyze(candidateId) };
      }
      default:
        throw new Error(`Unknown job: ${job.name}`);
    }
  };
}
