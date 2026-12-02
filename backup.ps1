# Creates a compressed Postgres backup in .\backups (pg_dump -Fc). Never deletes old backups.
. (Join-Path $PSScriptRoot 'scripts\ps\common.ps1')
Set-Location $Root
Use-Docker
Write-Step 'Backup database'
npm run --silent db:backup
if ($LASTEXITCODE -ne 0) { throw 'Backup gagal (apakah container postgres berjalan?).' }
Write-Step '5 backup terbaru'
Get-ChildItem (Join-Path $Root 'backups') -Filter '*.dump' | Sort-Object LastWriteTime -Descending |
  Select-Object -First 5 Name, @{ Name = 'KB'; Expression = { [math]::Round($_.Length / 1KB, 1) } }, LastWriteTime |
  Format-Table -AutoSize
Write-Host 'Uji apakah backup bisa dipulihkan: .\restore-check.ps1' -ForegroundColor Green
