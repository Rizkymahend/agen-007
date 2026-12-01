// Usage: npm run db:migrate
// Safe migration: refuses destructive SQL unless approved, backs up, then `prisma migrate deploy`.
// Never runs `prisma migrate reset` or `migrate dev`.
//
// To approve a reviewed destructive migration (after a backup you have checked):
//   ALLOW_DESTRUCTIVE_MIGRATION=<migration_name> npm run db:migrate
import {
  findDestructiveStatements,
  pendingMigrations,
  prisma,
  readMigration,
  run,
} from './db-lib.mjs';

let pending;
try {
  pending = pendingMigrations();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
if (pending.length === 0) {
  console.log('Tidak ada migrasi tertunda. Database sudah terbaru.');
  process.exit(0);
}

const approved = new Set(
  (process.env.ALLOW_DESTRUCTIVE_MIGRATION ?? '').split(',').filter(Boolean),
);
const blocked = [];
for (const name of pending) {
  const hits = findDestructiveStatements(readMigration(name));
  console.log(`- ${name}${hits.length ? `  ⚠ ${hits.join(', ')}` : '  (non-destruktif)'}`);
  if (hits.length && !approved.has(name)) blocked.push(name);
}
if (blocked.length) {
  console.error(
    `\nDitolak: migrasi berikut berisi perintah yang bisa menghapus data: ${blocked.join(', ')}.\n` +
      'Review SQL-nya, pastikan backup ada, lalu setujui per nama:\n' +
      `  ALLOW_DESTRUCTIVE_MIGRATION=${blocked.join(',')} npm run db:migrate`,
  );
  process.exit(1);
}

console.log('\nMembuat backup sebelum migrasi...');
if (run(process.execPath, ['scripts/db-backup.mjs']).status !== 0) {
  console.error('Backup gagal — migrasi dibatalkan.');
  process.exit(1);
}
process.exit(prisma(['migrate', 'deploy']).status);
