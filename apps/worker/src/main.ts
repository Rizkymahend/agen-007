import { createServer } from 'node:http';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { loadConfig, loadDotEnv } from '@agen-007/config';
import { createPrismaRepositories } from '@agen-007/database';
import {
  EVENTS,
  QUEUE_NAME,
  REDIS_KEYS,
  createLogger,
  watchStopFile,
  type CandidateAnalysis,
  type LogLevel,
} from '@agen-007/shared';
import { ProviderRegistry, createProviders } from '@agen-007/x-connectors';
import { setupAi } from './ai/setup.js';
import { setupNotifications } from './notify.js';
import { createProcessor } from './jobs.js';
import { pruneOldLogs, recoverOnBoot } from './scanner/recovery.js';
import { runScan } from './scanner/scan.js';
import { createScanScheduler } from './scanner/scheduler.js';

const WORKER_VERSION = '0.1.0';
const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_TTL_SECONDS = 30;
const SHUTDOWN_TIMEOUT_MS = 15_000;
/** Directory where stop.ps1 drops graceful-stop markers (project root `.run`). */
const RUN_DIR = process.env.AGEN007_RUN_DIR ?? '.run';
const REDIS_MAX_BACKOFF_MS = 10_000;
const SCHEDULE_SYNC_INTERVAL_MS = 30_000;
const QUEUE_CLOSE_TIMEOUT_MS = 2_000;
const LOG_PRUNE_INTERVAL_MS = 3_600_000;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref());

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig(process.env);
  const logger = createLogger('worker', config.logLevel);
  const repos = createPrismaRepositories(config.databaseUrl);
  const startedAt = Date.now();

  // BullMQ requires maxRetriesPerRequest: null on its connection.
  const connection = new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    retryStrategy: (times) => Math.min(times * 500, REDIS_MAX_BACKOFF_MS),
  });
  connection.on('error', (error) => logger.warn({ err: error.message }, 'redis unavailable'));

  const registry = new ProviderRegistry(createProviders(config.x));
  logger.info({ providers: registry.snapshot().map((p) => p.name) }, 'x providers registered');
  const queue = new Queue(QUEUE_NAME, { connection });
  const ai = setupAi(config, repos, queue, logger);
  const notify = setupNotifications(config, repos, logger);
  const onCandidateCreated = async (id: string, analysis: CandidateAnalysis) => {
    await ai?.onCandidateCreated(id, analysis);
    await notify.onCandidateCreated(id, analysis);
  };
  const scheduler = createScanScheduler({ queue, redis: connection, repos, registry, logger });

  const publish = async (type: string, payload: unknown) => {
    if (connection.status !== 'ready') return;
    await connection.publish(REDIS_KEYS.events, JSON.stringify({ type, payload }));
  };

  const record = async (message: string, level: LogLevel = 'info', context?: unknown) => {
    try {
      const entry = await repos.logs.append({ level, source: 'worker', message, context });
      await publish(EVENTS.log, entry);
    } catch (error) {
      logger.warn({ err: error }, 'could not persist log entry');
    }
  };

  const scan = async (trigger: 'schedule' | 'manual') => {
    await scheduler.setScanning(true);
    try {
      const session = await runScan({
        repos,
        registry,
        logger,
        trigger,
        onCandidateCreated,
      });
      await publish(EVENTS.scanner, session);
      await notify.onScanFinished(session);
      const summary = `Scan ${session.status}: ${session.postsFetched} diambil, ${session.newPosts} baru, ${session.candidatesCreated} kandidat baru`;
      const failed = session.status === 'failed' || session.status === 'partial';
      await record(summary, failed ? 'warn' : 'info', {
        sessionId: session.id,
        provider: session.provider,
        error: session.error,
      });
      return session;
    } finally {
      await scheduler.setScanning(false);
    }
  };

  // Single concurrency: scans never overlap, which also keeps provider usage predictable.
  // autorun is off so no job starts before boot recovery has closed stale sessions.
  const worker = new Worker(
    QUEUE_NAME,
    createProcessor(logger, { scan, aiAnalyze: ai?.aiAnalyze }),
    {
      connection,
      concurrency: 1,
      autorun: false,
    },
  );
  worker.on('failed', (job, error) => logger.error({ jobId: job?.id, err: error }, 'job failed'));
  worker.on('error', (error) => logger.warn({ err: error.message }, 'worker error'));

  const beat = async () => {
    if (connection.status !== 'ready') return;
    const heartbeat = { at: new Date().toISOString(), version: WORKER_VERSION };
    try {
      await connection.set(
        REDIS_KEYS.heartbeat,
        JSON.stringify(heartbeat),
        'EX',
        HEARTBEAT_TTL_SECONDS,
      );
      await connection.publish(
        REDIS_KEYS.events,
        JSON.stringify({ type: EVENTS.agentStatus, payload: { heartbeat: heartbeat.at } }),
      );
    } catch (error) {
      logger.warn({ err: error }, 'heartbeat failed');
    }
  };

  const prune = () =>
    pruneOldLogs(repos)
      .then((removed) => removed > 0 && logger.info({ removed }, 'old log entries pruned'))
      .catch((error: unknown) => logger.warn({ err: error }, 'log pruning failed'));

  const syncSchedule = () =>
    scheduler.sync().catch((error: unknown) => logger.warn({ err: error }, 'scanner sync failed'));

  const healthServer = createServer(async (req, res) => {
    if (req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    const redisUp = connection.status === 'ready';
    const databaseUp = await repos.ping();
    res.writeHead(redisUp && databaseUp ? 200 : 503, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        status: redisUp && databaseUp ? 'ok' : 'degraded',
        service: 'worker',
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        checks: { redis: redisUp ? 'up' : 'down', database: databaseUp ? 'up' : 'down' },
      }),
    );
  });

  const timers: NodeJS.Timeout[] = [];
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => {
      logger.error('shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    force.unref();

    timers.forEach(clearInterval);
    // Wait for the active job only when Redis is reachable; otherwise close() would block forever.
    await worker.close(connection.status !== 'ready');
    await Promise.race([queue.close(), delay(QUEUE_CLOSE_TIMEOUT_MS)]);
    await record('Worker berhenti');
    if (healthServer.listening) {
      await new Promise<void>((resolve) => healthServer.close(() => resolve()));
    }
    if (connection.status === 'ready') {
      await connection.del(REDIS_KEYS.heartbeat).catch(() => undefined);
    }
    connection.disconnect();
    await repos.close().catch(() => undefined);
    logger.info('shutdown complete');
    process.exit(0);
  };
  // Registered before any awaited boot step so Ctrl+C during a slow boot still shuts down cleanly.
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  watchStopFile(RUN_DIR, 'worker', () => void shutdown('stop-file'));

  healthServer.listen(config.worker.healthPort, '127.0.0.1', () => {
    logger.info({ port: config.worker.healthPort }, 'worker health endpoint listening');
  });
  timers.push(setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS));
  void beat();

  const recovery = await recoverOnBoot(repos, registry, logger);
  if (shuttingDown) return;
  await record(
    recovery.staleSessions > 0
      ? `Worker dimulai; ${recovery.staleSessions} sesi scan yang terputus ditandai gagal`
      : 'Worker dimulai',
    recovery.staleSessions > 0 ? 'warn' : 'info',
  );
  if (shuttingDown) return;

  void worker.run().catch((error: unknown) => logger.error({ err: error }, 'worker stopped'));
  timers.push(setInterval(() => void prune(), LOG_PRUNE_INTERVAL_MS));
  void prune();
  timers.push(setInterval(() => void syncSchedule(), SCHEDULE_SYNC_INTERVAL_MS));
  void syncSchedule();
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
