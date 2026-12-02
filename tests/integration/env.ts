import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';

export const TEST_SCHEMA = 'integration_test';

/** Reads the isolated URLs prepared by scripts/test-integration.mjs and refuses anything else. */
export function integrationEnv(): { databaseUrl: string; redisUrl: string } {
  const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
  const redisUrl = process.env.INTEGRATION_REDIS_URL;
  if (!databaseUrl || !redisUrl) {
    throw new Error('Jalankan lewat `npm run test:integration` (butuh Postgres + Redis asli).');
  }
  // Safety: these tests truncate tables and flush Redis, so never point them at app data.
  if (new URL(databaseUrl).searchParams.get('schema') !== TEST_SCHEMA) {
    throw new Error(`INTEGRATION_DATABASE_URL harus memakai schema=${TEST_SCHEMA}`);
  }
  if (new URL(redisUrl).pathname !== '/15') {
    throw new Error('INTEGRATION_REDIS_URL harus memakai Redis DB 15');
  }
  return { databaseUrl, redisUrl };
}

const APP_TABLES = [
  'ai_analyses',
  'api_usage',
  'candidate_reviews',
  'candidates',
  'x_posts',
  'x_accounts',
  'x_sources',
  'scan_sessions',
  'scan_cursors',
  'scanner_filters',
  '"LogEntry"',
  '"Wallet"',
  '"AgentSettings"',
  '"Transaction"',
];

/** Empties every app table inside the isolated test schema only. */
export async function resetTestSchema(databaseUrl: string): Promise<void> {
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    const tables = APP_TABLES.map((t) => `"${TEST_SCHEMA}".${t.startsWith('"') ? t : `"${t}"`}`);
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.join(', ')} CASCADE`);
  } finally {
    await prisma.$disconnect();
  }
}

export async function flushTestRedis(redisUrl: string): Promise<void> {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  try {
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}
