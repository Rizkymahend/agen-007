// Usage: npm run db:verify
// Read-only health check of the local database stack. Exits non-zero on any failure.
import { createConnection } from 'node:net';
import { Redis } from 'ioredis';
import { pendingMigrations, prisma, psql } from './db-lib.mjs';

const EXPECTED_TABLES = [
  'AgentSettings',
  'Wallet',
  'LogEntry',
  'Transaction',
  'x_sources',
  'x_accounts',
  'x_posts',
  'candidates',
  'candidate_reviews',
  'scan_sessions',
  'scanner_filters',
  'scan_cursors',
  'ai_analyses',
  'api_usage',
];

const results = [];
const check = async (label, fn) => {
  try {
    const detail = await fn();
    results.push({ ok: true, label, detail });
  } catch (error) {
    results.push({ ok: false, label, detail: error.message });
  }
};

const reachable = (url, fallbackPort) =>
  new Promise((resolve, reject) => {
    const socket = createConnection({
      host: url.hostname,
      port: Number(url.port || fallbackPort),
      timeout: 2000,
    });
    socket.once('connect', () => (socket.destroy(), resolve('terjangkau')));
    socket.once('error', (e) => reject(e));
    socket.once('timeout', () => (socket.destroy(), reject(new Error('timeout'))));
  });

await check('Postgres port', () => reachable(new URL(process.env.DATABASE_URL), 5432));
await check('Migrasi', () => {
  const pending = pendingMigrations();
  if (pending.length) throw new Error(`tertunda: ${pending.join(', ')}`);
  return 'semua diterapkan';
});
await check('Tabel', () => {
  const { stdout, status, stderr } = psql(
    "select tablename from pg_tables where schemaname='public'",
  );
  if (status !== 0) throw new Error(stderr.trim());
  const have = new Set(stdout.split(/\r?\n/).filter(Boolean));
  const missing = EXPECTED_TABLES.filter((t) => !have.has(t));
  if (missing.length) throw new Error(`tidak ada: ${missing.join(', ')}`);
  return `${EXPECTED_TABLES.length} tabel aplikasi ada`;
});
await check('Drift skema vs schema.prisma', () => {
  const { status, stdout, stderr } = prisma(
    [
      'migrate',
      'diff',
      '--from-url',
      process.env.DATABASE_URL,
      '--to-schema-datamodel',
      'prisma/schema.prisma',
      '--exit-code',
    ],
    { capture: true },
  );
  if (status === 0) return 'tidak ada perbedaan';
  throw new Error(status === 2 ? `ada perbedaan:\n${stdout}` : stderr.trim());
});
await check('Redis (dengan password)', async () => {
  const redis = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
    retryStrategy: () => null,
  });
  try {
    await redis.connect();
    const pong = await redis.ping();
    const policy = (await redis.config('GET', 'maxmemory-policy'))[1];
    if (policy !== 'noeviction')
      throw new Error(`maxmemory-policy=${policy} (BullMQ butuh noeviction)`);
    return `${pong}, noeviction`;
  } finally {
    redis.disconnect();
  }
});

for (const r of results) console.log(`${r.ok ? '✔' : '✘'} ${r.label}: ${r.detail}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
