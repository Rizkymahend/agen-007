// Usage: npm run db:migration:new -- <name>
// Safe replacement for `prisma migrate dev`: generates SQL for schema.prisma changes using a
// temporary shadow database (created and dropped here). It never touches the app database.
// Review the generated file, then apply it with `npm run db:migrate`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MIGRATIONS_DIR, findDestructiveStatements, prisma, psql } from './db-lib.mjs';

const name = process.argv[2];
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error(
    'Beri nama migrasi (huruf kecil, angka, _): npm run db:migration:new -- add_something',
  );
  process.exit(1);
}

const SHADOW_DB = 'agen_007_shadow_tmp';
const shadowUrl = new URL(process.env.DATABASE_URL);
shadowUrl.pathname = `/${SHADOW_DB}`;

const created = psql(`CREATE DATABASE ${SHADOW_DB}`);
if (created.status !== 0) {
  console.error(`Gagal membuat shadow DB: ${created.stderr.trim()}`);
  process.exit(1);
}
try {
  const diff = prisma(
    [
      'migrate',
      'diff',
      '--from-migrations',
      MIGRATIONS_DIR,
      '--to-schema-datamodel',
      'prisma/schema.prisma',
      '--shadow-database-url',
      shadowUrl.toString(),
      '--script',
    ],
    { capture: true },
  );
  if (diff.status !== 0) throw new Error(diff.stderr.trim());
  if (/This is an empty migration/.test(diff.stdout) || diff.stdout.trim() === '') {
    console.log('Tidak ada perubahan skema.');
    process.exitCode = 0;
  } else {
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const dir = join(MIGRATIONS_DIR, `${stamp}_${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'migration.sql'), diff.stdout);
    const hits = findDestructiveStatements(diff.stdout);
    console.log(`Dibuat: ${dir}/migration.sql`);
    if (hits.length)
      console.warn(
        `⚠ Berisi perintah destruktif: ${hits.join(', ')} — tulis ulang secara aditif atau minta persetujuan.`,
      );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  psql(`DROP DATABASE IF EXISTS ${SHADOW_DB}`);
}
