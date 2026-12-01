import type { Repositories } from '@agen-007/database';
import type { Logger } from '@agen-007/shared';
import type { ProviderRegistry } from '@agen-007/x-connectors';

const DAY_MS = 86_400_000;
export const LOG_RETENTION_DAYS = 30;
export const STALE_SESSION_REASON =
  'Worker berhenti saat scan berjalan (dipulihkan saat start ulang)';

export interface RecoveryResult {
  staleSessions: number;
  restoredProviders: number;
}

/**
 * Runs once at worker start: closes scan sessions left `running` by a crash or restart,
 * and restores persisted provider health (e.g. an active rate-limit window) so the
 * restarted worker does not immediately hit a provider that is still limited.
 * Each step is independent; a failing database must not stop the worker from booting.
 */
export async function recoverOnBoot(
  repos: Repositories,
  registry: ProviderRegistry,
  logger: Logger,
): Promise<RecoveryResult> {
  const result: RecoveryResult = { staleSessions: 0, restoredProviders: 0 };
  try {
    result.staleSessions = await repos.scanner.recoverStaleSessions(STALE_SESSION_REASON);
  } catch (error) {
    logger.warn({ err: error }, 'could not recover stale scan sessions');
  }
  try {
    const saved = await repos.x.listSources();
    registry.restore(saved);
    result.restoredProviders = saved.length;
  } catch (error) {
    logger.warn({ err: error }, 'could not restore provider health');
  }
  return result;
}

/** Deletes activity log entries older than the retention window. */
export async function pruneOldLogs(repos: Repositories, now = Date.now()): Promise<number> {
  return repos.logs.prune(new Date(now - LOG_RETENTION_DAYS * DAY_MS));
}
