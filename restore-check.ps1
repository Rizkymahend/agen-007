# Proves a backup can be restored, WITHOUT touching the app database: restores it into a
# temporary database, counts tables and migrations, then drops the temporary database.
# Usage: .\restore-check.ps1                 (latest backup)
#        .\restore-check.ps1 -File backups\x.dump
param([string]$File)
. (Join-Path $PSScriptRoot 'scripts\ps\common.ps1')
Set-Location $Root
Use-Docker

if (-not $File) {
  $latest = Get-ChildItem (Join-Path $Root 'backups') -Filter '*.dump' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $latest) { throw 'Belum ada backup. Jalankan .\backup.ps1 dulu.' }
  $File = $latest.FullName
}
if (-not (Test-Path $File)) { throw "File tidak ditemukan: $File" }

$user = Get-EnvValue 'POSTGRES_USER' 'agen_007'
$appDb = Get-EnvValue 'POSTGRES_DB' 'agen_007'
$checkDb = 'agen_007_restore_check'
if ($checkDb -eq $appDb) { throw 'Nama database uji sama dengan database aplikasi - dibatalkan.' }

function Invoke-Psql([string]$Database, [string]$Sql) {
  $output = docker compose exec -T postgres psql -U $user -d $Database -v ON_ERROR_STOP=1 -Atc $Sql
  if ($LASTEXITCODE -ne 0) { throw "psql gagal: $Sql" }
  return $output
}

Write-Step "Uji pemulihan: $(Split-Path -Leaf $File)"
try {
  Invoke-Psql $appDb "DROP DATABASE IF EXISTS $checkDb" | Out-Null
  Invoke-Psql $appDb "CREATE DATABASE $checkDb" | Out-Null
  # Copy the dump into the container (binary-safe; PowerShell pipes would corrupt it).
  docker compose cp $File 'postgres:/tmp/restore-check.dump'
  if ($LASTEXITCODE -ne 0) { throw 'Gagal menyalin backup ke container.' }
  docker compose exec -T postgres pg_restore -U $user -d $checkDb --no-owner --exit-on-error /tmp/restore-check.dump
  if ($LASTEXITCODE -ne 0) { throw 'pg_restore gagal - backup ini TIDAK bisa dipulihkan.' }

  $tables = Invoke-Psql $checkDb "select count(*) from pg_tables where schemaname='public'"
  $migrations = Invoke-Psql $checkDb "select count(*) from public._prisma_migrations where finished_at is not null"
  Write-Ok "Dipulihkan: $tables tabel, $migrations migrasi tercatat"
  Write-Host 'Backup ini bisa dipulihkan.' -ForegroundColor Green
} finally {
  docker compose exec -T postgres rm -f /tmp/restore-check.dump | Out-Null
  Invoke-Psql $appDb "DROP DATABASE IF EXISTS $checkDb" | Out-Null
  Write-Ok 'Database uji dihapus; database aplikasi tidak disentuh.'
}
