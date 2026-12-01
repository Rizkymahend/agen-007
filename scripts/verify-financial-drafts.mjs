// Usage: node scripts/verify-financial-drafts.mjs
// Proves the DRAFT financial migrations on a throwaway database (created and dropped here):
// applies 0001-0003, seeds sample rows, applies drafts 0004/0005, then checks that every value
// survived and that the safety constraints reject bad rows. The app database is never touched.
import { readFileSync } from 'node:fs';
import { prisma, psql, run } from './db-lib.mjs';

const DB = 'agen_007_draft_check';
const user = process.env.POSTGRES_USER || 'agen_007';
const url = new URL(process.env.DATABASE_URL);
url.pathname = `/${DB}`;

const sqlIn = (sql) =>
  run(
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
      DB,
      '-v',
      'ON_ERROR_STOP=1',
      '-Atc',
      sql,
    ],
    {
      capture: true,
    },
  );
const fileIn = (path) =>
  run(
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
      DB,
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
      '-c',
      readFileSync(path, 'utf8'),
    ],
    {
      capture: true,
    },
  );

const results = [];
const expect = (label, ok, detail = '') => results.push({ label, ok, detail });
const must = (r, label) => {
  if (r.status !== 0) throw new Error(`${label}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};

psql(`DROP DATABASE IF EXISTS ${DB}`);
must(psql(`CREATE DATABASE ${DB}`), 'create db');
try {
  must(
    prisma(['migrate', 'deploy'], { capture: true, env: { DATABASE_URL: url.toString() } }),
    'migrate 0001-0003',
  );

  must(
    sqlIn(`
      INSERT INTO "AgentSettings" (id, "agentEnabled", "pollIntervalSeconds", "maxGasGwei", notes, "updatedAt")
        VALUES (1, false, 30, 1.123456789, '', '2026-12-02 05:00:00.123');
      INSERT INTO "Transaction" (id, hash, "chainId", kind, status, "walletAddress", "blockNumber", "createdAt")
        VALUES ('t1', '0xabc', 46630, 'swap', 'confirmed', '0x52908400098527886E0F7030069857D2E4169EE7', 2147483000, '2026-12-02 05:00:00.456');
      INSERT INTO "LogEntry" (id, level, source, message, "createdAt") VALUES ('l1', 'info', 'test', 'x', '2026-12-02 05:00:00.789');`),
    'seed',
  );
  // Same normalized query before and after: identical output proves no value changed.
  const SNAPSHOT = `SELECT "maxGasGwei"::numeric(38,9)::text
      || '|' || (SELECT "chainId" || '|' || "blockNumber" || '|' || extract(epoch FROM "createdAt") FROM "Transaction")
      || '|' || (SELECT extract(epoch FROM "createdAt") FROM "LogEntry")
      || '|' || extract(epoch FROM "updatedAt")
    FROM "AgentSettings"`;
  const before = must(sqlIn(SNAPSHOT), 'read before');
  must(fileIn('docs/database/drafts/0004_financial_types.sql'), 'draft 0004');
  const after = must(sqlIn(SNAPSHOT), 'read after');
  expect(
    '0004 semua nilai identik sebelum/sesudah',
    before === after,
    `sebelum=${before} | sesudah=${after}`,
  );
  expect('0004 nilai contoh benar', before.startsWith('1.123456789|46630|2147483000|'), before);

  const types = must(
    sqlIn(`SELECT string_agg(table_name||'.'||column_name||'='||data_type, ', ' ORDER BY table_name, column_name) FROM information_schema.columns
           WHERE table_schema='public' AND ((table_name='Transaction' AND column_name IN ('chainId','blockNumber','createdAt')) OR (table_name='AgentSettings' AND column_name='maxGasGwei'))`),
    'types',
  );
  expect(
    '0004 tipe kolom berubah',
    /blockNumber=bigint/.test(types) &&
      /chainId=bigint/.test(types) &&
      /createdAt=timestamp with time zone/.test(types) &&
      /maxGasGwei=numeric/.test(types),
    types,
  );
  expect(
    '0004 tidak ada TIMESTAMP tanpa zona tersisa',
    must(
      sqlIn(
        `SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND data_type='timestamp without time zone' AND table_name <> '_prisma_migrations'`,
      ),
      'tz',
    ) === '0',
  );

  must(fileIn('docs/database/drafts/0005_financial_tables.sql'), 'draft 0005');
  const tables = must(
    sqlIn(
      `SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename IN ('master_wallets','execution_wallets','capital_allocations','capital_returns','wallet_reconciliation','transaction_approvals','trade_ledger','fee_income_records','operating_expenses','pnl_records')`,
    ),
    'tables',
  );
  expect('0005 membuat 10 tabel', tables === '10', tables);

  const uint256 = must(sqlIn(`SELECT (2::numeric ^ 256 - 1)::numeric(78,0)::text`), 'uint256');
  expect(
    'NUMERIC(78,0) memuat uint256 maks',
    uint256 === '115792089237316195423570985008687907853269984665640564039457584007913129639935',
    uint256,
  );

  const reject = (label, sql) => {
    const r = sqlIn(sql);
    expect(
      label,
      r.status !== 0,
      r.status !== 0 ? r.stderr.trim().split('\n')[0] : 'TIDAK ditolak',
    );
  };
  reject(
    'approval "approved" tanpa decided_by ditolak',
    `INSERT INTO transaction_approvals (kind, chain_id, from_address, to_address, amount_raw, payload, payload_hash, requested_by, expires_at, status)
    VALUES ('trade', 1, '0x52908400098527886E0F7030069857D2E4169EE7', '0x52908400098527886E0F7030069857D2E4169EE7', 1, '{}', '0x${'a'.repeat(64)}', 'agent', now() + interval '1 hour', 'approved')`,
  );
  reject(
    'alamat tidak valid ditolak',
    `INSERT INTO master_wallets (chain_id, address, label, custody_type) VALUES (1, '0x123', 'x', 'watch_only')`,
  );
  reject(
    'key custody tak dikenal ditolak',
    `INSERT INTO master_wallets (chain_id, address, label, custody_type) VALUES (1, '0x52908400098527886E0F7030069857D2E4169EE7', 'x', 'plaintext_key')`,
  );
  must(
    sqlIn(`INSERT INTO transaction_approvals (id, kind, chain_id, from_address, to_address, amount_raw, payload, payload_hash, requested_by, expires_at, status, decided_by, decided_at)
    VALUES ('00000000-0000-0000-0000-000000000001', 'trade', 1, '0x52908400098527886E0F7030069857D2E4169EE7', '0x52908400098527886E0F7030069857D2E4169EE7', 1, '{}', '0x${'a'.repeat(64)}', 'agent', now() + interval '1 hour', 'approved', 'owner', now());
    INSERT INTO trade_ledger (occurred_at, chain_id, block_number, tx_hash, log_index, wallet_address, side, token_address, token_decimals, token_amount_raw, quote_decimals, quote_amount_raw, gas_fee_native_raw, approval_id)
    VALUES (now(), 1, 1, '0x${'b'.repeat(64)}', 0, '0x52908400098527886E0F7030069857D2E4169EE7', 'buy', '0x52908400098527886E0F7030069857D2E4169EE7', 18, 1, 18, 1, 1, '00000000-0000-0000-0000-000000000001')`),
    'ledger insert',
  );
  reject(
    'trade_ledger UPDATE ditolak (append-only)',
    `UPDATE trade_ledger SET token_amount_raw = 2`,
  );
  reject('trade_ledger DELETE ditolak (append-only)', `DELETE FROM trade_ledger`);
} catch (error) {
  expect('eksekusi', false, error.message);
} finally {
  psql(`DROP DATABASE IF EXISTS ${DB}`);
}

for (const r of results)
  console.log(`${r.ok ? '✔' : '✘'} ${r.label}${r.detail ? ` — ${r.detail}` : ''}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
