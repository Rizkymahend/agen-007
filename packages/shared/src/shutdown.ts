import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const POLL_MS = 1000;

/**
 * Graceful-stop channel for Windows, where background processes cannot receive SIGTERM:
 * `stop.ps1` creates `.run/stop-<service>` and the service runs its normal shutdown.
 * Returns a function that stops polling.
 */
export function watchStopFile(runDir: string, service: string, onStop: () => void): () => void {
  const file = join(runDir, `stop-${service}`);
  if (existsSync(file)) rmSync(file, { force: true }); // stale marker from a previous run
  const timer = setInterval(() => {
    if (!existsSync(file)) return;
    rmSync(file, { force: true });
    clearInterval(timer);
    onStop();
  }, POLL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
