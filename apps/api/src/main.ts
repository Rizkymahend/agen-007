import { createServer } from 'node:http';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { createChainClient, destroyChainClient, pingRpc } from '@agen-007/blockchain';
import { loadConfig, loadDotEnv } from '@agen-007/config';
import { createPrismaRepositories } from '@agen-007/database';
import { QUEUE_NAME, createLogger, watchStopFile } from '@agen-007/shared';
import { createApp } from './app.js';
import { SessionManager } from './auth.js';
import { attachRealtime } from './realtime.js';
import { createAgentStatusReader } from './services/agent-status.js';
import { createScannerService } from './services/scanner.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
/** Directory where stop.ps1 drops graceful-stop markers (project root `.run`). */
const RUN_DIR = process.env.AGEN007_RUN_DIR ?? '.run';
const REDIS_MAX_BACKOFF_MS = 10_000;

function createRedis(url: string): Redis {
  return new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 500, REDIS_MAX_BACKOFF_MS),
  });
}

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig(process.env);
  const logger = createLogger('api', config.logLevel);

  const repos = createPrismaRepositories(config.databaseUrl);
  const redis = createRedis(config.redisUrl);
  const subscriber = createRedis(config.redisUrl);
  for (const client of [redis, subscriber]) {
    client.on('error', (error) => logger.warn({ err: error.message }, 'redis unavailable'));
    client.connect().catch(() => undefined); // retryStrategy keeps reconnecting
  }
  const chain = createChainClient(config.chain.rpcUrl, config.chain.chainId);
  const sessions = new SessionManager(config.auth.sessionSecret, config.auth.sessionTtlMs);
  const agentStatus = createAgentStatusReader(redis, repos);
  const queue = new Queue(QUEUE_NAME, { connection: redis });
  queue.on('error', (error) => logger.warn({ err: error.message }, 'queue unavailable'));
  const scanner = createScannerService(redis, queue, repos);

  const app = createApp({
    config,
    logger,
    repos,
    sessions,
    chain,
    agentStatus,
    scanner,
    startedAt: Date.now(),
    probes: {
      database: () => repos.ping(),
      redis: async () =>
        redis.status === 'ready' && (await redis.ping().catch(() => '')) === 'PONG',
      rpc: async () => (chain ? ((await pingRpc(chain)) ? 'up' : 'down') : 'disabled'),
    },
  });

  const httpServer = createServer(app);
  const realtime = attachRealtime({
    httpServer,
    sessions,
    subscriber,
    agentStatus,
    logger,
    allowedOrigins: config.web.origins,
  });

  httpServer.listen(config.api.port, config.api.host, () => {
    logger.info({ host: config.api.host, port: config.api.port }, 'api listening');
  });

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

    await realtime.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    httpServer.closeAllConnections();
    destroyChainClient(chain);
    await Promise.allSettled([queue.close(), repos.close(), redis.quit(), subscriber.quit()]);
    logger.info('shutdown complete');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  watchStopFile(RUN_DIR, 'api', () => void shutdown('stop-file'));
}

main().catch((error: unknown) => {
  // Logger may not exist yet (config errors), so write directly to stderr.
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
