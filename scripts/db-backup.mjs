// Usage: npm run db:backup
// Writes a compressed pg_dump of the compose Postgres into backups/ (gitignored).
// Run before any schema change; restore with:
//   docker compose exec -T postgres pg_restore -U <user> -d <db> --clean < backups/<file>.dump
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');
const user = process.env.POSTGRES_USER || 'agen_007';
const db = process.env.POSTGRES_DB || 'agen_007';

mkdirSync('backups', { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = join('backups', `${db}-${stamp}.dump`);
const out = createWriteStream(file);

const dump = spawn(
  'docker',
  ['compose', 'exec', '-T', 'postgres', 'pg_dump', '-U', user, '-d', db, '-Fc'],
  {
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
dump.stdout.pipe(out);
dump.on('error', (error) => {
  console.error(`Backup gagal: ${error.message} (apakah Docker berjalan?)`);
  process.exit(1);
});
dump.on('close', (code) => {
  out.close(() => {
    if (code !== 0) {
      console.error(`pg_dump keluar dengan kode ${code}; file ${file} tidak valid`);
      process.exit(1);
    }
    console.log(`Backup tersimpan: ${file} (${statSync(file).size} byte)`);
  });
});
