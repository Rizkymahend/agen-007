# Starts Agen 007 locally: Postgres + Redis (Docker), migrations, API, worker, dashboard.
# Everything binds to 127.0.0.1. Data volumes are never deleted.
# Usage: .\start.ps1            (add -SkipBuild to reuse the last build)
param([switch]$SkipBuild)
. (Join-Path $PSScriptRoot 'scripts\ps\common.ps1')
Set-Location $Root
New-Item -ItemType Directory -Force $RunDir, $LogDir | Out-Null

$existing = Get-Pids
if ($existing) {
  $alive = @($existing.PSObject.Properties | Where-Object { Test-Pid $_.Value })
  if ($alive.Count -gt 0) { throw 'Agen 007 sudah berjalan. Jalankan .\stop.ps1 dulu, atau .\status.ps1 untuk melihat.' }
}

Write-Step '1/9 Validasi .env'
if (-not (Test-Path (Join-Path $Root '.env'))) { throw '.env tidak ada. Salin .env.example menjadi .env lalu isi.' }
npm run --silent env:check
if ($LASTEXITCODE -ne 0) { throw 'Konfigurasi .env tidak valid (lihat pesan di atas).' }

Write-Step '2/9 Docker'
Use-Docker
if ((Invoke-Native 'docker info') -ne 0) { throw 'Docker engine belum berjalan. Buka Docker Desktop lalu ulangi.' }
docker compose up -d postgres redis
if ($LASTEXITCODE -ne 0) { throw 'docker compose up gagal.' }

foreach ($service in 'postgres', 'redis') {
  $step = if ($service -eq 'postgres') { '3/9' } else { '4/9' }
  Write-Step "$step Menunggu $service healthy"
  $id = (docker compose ps -q $service).Trim()
  $healthy = $false
  for ($i = 0; $i -lt 60; $i++) {
    if ((docker inspect --format '{{.State.Health.Status}}' $id) -eq 'healthy') { $healthy = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $healthy) { throw "$service tidak healthy setelah 120 detik." }
  Write-Ok $service
}

Write-Step '5/9 Migrasi (non-destruktif, dengan backup)'
npm run --silent db:migrate
if ($LASTEXITCODE -ne 0) { throw 'Migrasi gagal atau ditolak guard. Tidak ada service yang dijalankan.' }
npm run --silent db:verify
if ($LASTEXITCODE -ne 0) { throw 'db:verify gagal.' }

if (-not $SkipBuild) {
  Write-Step '6/9 Build'
  if ((Invoke-Native 'npm run build' (Join-Path $LogDir 'build.log')) -ne 0) { throw "Build gagal. Lihat $LogDir\build.log" }
  Write-Ok 'build'
}

function Start-Service2([string]$Name, [string]$WorkDir, [string[]]$NodeArgs) {
  $process = Start-Process -FilePath 'node' -ArgumentList $NodeArgs -WorkingDirectory $WorkDir `
    -RedirectStandardOutput (Join-Path $LogDir "$Name.log") `
    -RedirectStandardError (Join-Path $LogDir "$Name.err.log") `
    -WindowStyle Hidden -PassThru
  return $process.Id
}

Write-Step '7/9 Menjalankan API dan worker'
$pids = [ordered]@{
  api    = Start-Service2 'api' $Root @('apps/api/dist/main.js')
  worker = Start-Service2 'worker' $Root @('apps/worker/dist/main.js')
}
Write-Step '8/9 Menjalankan dashboard'
$pids.web = Start-Service2 'web' (Join-Path $Root 'apps\web') @('../../node_modules/vite/bin/vite.js', 'preview')
$pids | ConvertTo-Json | Set-Content -Encoding ascii $PidFile

Write-Step '9/9 Health check'
$ports = Get-Ports
$checks = [ordered]@{
  api    = "http://127.0.0.1:$($ports.Api)/api/health"
  worker = "http://127.0.0.1:$($ports.Worker)/health"
  web    = "http://127.0.0.1:$($ports.Web)/"
}
foreach ($name in $checks.Keys) {
  $code = 0
  for ($i = 0; $i -lt 30 -and $code -eq 0; $i++) { Start-Sleep -Seconds 1; $code = Test-Http $checks[$name] }
  if ($code -eq 200) { Write-Ok "$name ($code)" } else { Write-Warn2 "$name menjawab $code - cek logs\$name.log" }
}

Write-Host ''
Write-Host "Dashboard : http://127.0.0.1:$($ports.Web)" -ForegroundColor Green
Write-Host "API       : http://127.0.0.1:$($ports.Api)/api/health"
Write-Host "Worker    : http://127.0.0.1:$($ports.Worker)/health"
Write-Host "Log       : $LogDir"
Write-Host 'Hentikan dengan .\stop.ps1 (data database tetap tersimpan).'
