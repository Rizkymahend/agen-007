// Usage: npm run test:integration   (requires `npm run db:up` first)
// Runs integration tests against the real compose Postgres + Redis, isolated from app data:
//   - Postgres: separate schema `integration_test` (the app uses `public`)
//   - Redis:    logical database 15 (the app uses 0)
// Migrations are applied with `prisma migrate deploy` (never reset, never drop).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';

if (existsSync('.env')) process.loadEnvFile('.env');

export const TEST_SCHEMA = 'integration_test';
export const TEST_REDIS_DB = '15';

function testUrls() {
  if (!process.env.DATABASE_URL || !process.env.REDIS_URL) {
    throw new Error('DATABASE_URL dan REDIS_URL harus ada di .env');
  }
  const db = new URL(process.env.DATABASE_URL);
  db.searchParams.set('schema', TEST_SCHEMA);
  const redis = new URL(process.env.REDIS_URL);
  redis.pathname = `/${TEST_REDIS_DB}`;
  return { databaseUrl: db.toString(), redisUrl: redis.toString(), db, redis };
}

const reachable = (host, port) =>
  new Promise((resolve) => {
    const socket = createConnection({ host, port: Number(port), timeout: 2000 });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => (socket.destroy(), resolve(false)));
  });

const run = (cmd, args, env) => {
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...env },
  });
  return result.status ?? 1;
};

const { databaseUrl, redisUrl, db, redis } = testUrls();
const [pgUp, redisUp] = await Promise.all([
  reachable(db.hostname, db.port || 5432),
  reachable(redis.hostname, redis.port || 6379),
]);
if (!pgUp || !redisUp) {
  console.error(
    `Postgres ${pgUp ? 'OK' : 'TIDAK TERJANGKAU'}, Redis ${redisUp ? 'OK' : 'TIDAK TERJANGKAU'}.\n` +
      'Jalankan Docker lalu `npm run db:up` sebelum tes integrasi.',
  );
  process.exit(1);
}

console.log(`Menerapkan migrasi ke schema terpisah "${TEST_SCHEMA}" (migrate deploy)...`);
if (run('npx', ['prisma', 'migrate', 'deploy'], { DATABASE_URL: databaseUrl }) !== 0)
  process.exit(1);

process.exit(
  run('npx', ['vitest', 'run', '-c', 'vitest.integration.config.ts'], {
    INTEGRATION_DATABASE_URL: databaseUrl,
    INTEGRATION_REDIS_URL: redisUrl,
  }),
);
