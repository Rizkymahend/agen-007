// Shared helpers for the db:* scripts. Nothing here ever resets or drops app data.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');

export const MIGRATIONS_DIR = join('prisma', 'migrations');

/** Prisma CLI entry, run with node directly so no shell ever re-parses arguments (URLs hold passwords). */
const PRISMA_CLI = createRequire(import.meta.url).resolve('prisma/build/index.js');

/** Statements that can lose data. A migration containing one needs explicit approval. */
export const DESTRUCTIVE_PATTERNS = [
  { name: 'DROP TABLE', re: /\bDROP\s+TABLE\b/i },
  { name: 'DROP COLUMN', re: /\bDROP\s+COLUMN\b/i },
  { name: 'DROP SCHEMA', re: /\bDROP\s+SCHEMA\b/i },
  { name: 'DROP TYPE', re: /\bDROP\s+TYPE\b/i },
  { name: 'TRUNCATE', re: /\bTRUNCATE\b/i },
  { name: 'DELETE FROM', re: /\bDELETE\s+FROM\b/i },
  { name: 'ALTER COLUMN ... TYPE', re: /\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i },
];

/** Strips SQL comments so commented-out statements do not trigger the guard. */
const stripComments = (sql) => sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

export function findDestructiveStatements(sql) {
  const code = stripComments(sql);
  return DESTRUCTIVE_PATTERNS.filter((p) => p.re.test(code)).map((p) => p.name);
}

export function listMigrations() {
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

export const readMigration = (name) =>
  readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');

export function run(cmd, args, { env = {}, capture = false } = {}) {
  const result = spawnSync(cmd, args, {
    shell: false,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Runs the Prisma CLI without a shell. */
export const prisma = (args, opts) => run(process.execPath, [PRISMA_CLI, ...args], opts);

/** Names of migrations not yet applied to DATABASE_URL, parsed from `prisma migrate status`. */
export function pendingMigrations() {
  const { stdout, stderr, status } = prisma(['migrate', 'status'], { capture: true });
  const text = stdout + stderr;
  if (/P1001|Can't reach database/.test(text))
    throw new Error('Database tidak terjangkau. Jalankan `npm run db:up`.');
  if (/up to date/i.test(text)) return [];
  const known = new Set(listMigrations());
  const block = text.split(/not yet been applied:/i)[1] ?? '';
  const pending = block
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => known.has(l));
  if (pending.length === 0 && status !== 0)
    throw new Error(`prisma migrate status gagal:\n${text}`);
  return pending;
}

/** Runs one SQL statement in the compose Postgres as the configured user (no shell). */
export function psql(sql) {
  const user = process.env.POSTGRES_USER || 'agen_007';
  const db = process.env.POSTGRES_DB || 'agen_007';
  return run(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      user,
      '-d',
      db,
      '-v',
      'ON_ERROR_STOP=1',
      '-Atc',
      sql,
    ],
    { capture: true },
  );
}
