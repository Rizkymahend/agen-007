# Project Review — Agen 007 (ex Agent Sony)

Tanggal: 2026-12-02 · Lokasi: `D:\Claude\agen-007` · Status pengembangan: sampai X Agent.

Review ini tidak menghapus file, tidak mereset database, dan tidak membangun ulang apa pun. Perbaikan yang dibuat hanya di dalam X Agent (lihat `X_AGENT_AUDIT.md`). Semua perubahan struktural di bawah **menunggu persetujuan**.

## Ringkasan

- Kode rapi dan teruji untuk ukurannya: 89 tes lulus, coverage 83,6%, lint bersih, build hijau.
- Risiko terbesar **bukan di kode**, tapi di verifikasi: Postgres, Redis, dan X API belum pernah dijalankan sungguhan. Semua lapisan yang menyentuh layanan eksternal berstatus UNVERIFIED.
- Proyek **belum memakai git**, jadi tidak ada riwayat dan tidak bisa rollback.

## Hasil cek

| Cek                                 | Hasil                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                          | 89/89 lulus (11 file)                                                                                                                                         |
| Coverage                            | 83,6% — catatan: `prisma-*.ts`, `main.ts`, `realtime.ts` dikecualikan, jadi angka ini tidak mencakup lapisan DB                                               |
| `npm run lint` / `prettier --check` | Bersih                                                                                                                                                        |
| `npm run build`                     | Berhasil (api, worker, web)                                                                                                                                   |
| `npm audit`                         | 18 kerentanan (2 critical, 10 high, 6 moderate); di dependency produksi: react-router, ws (via socket.io-client & ethers), prisma/@prisma/config, zod, effect |
| Versi ganda dependency inti         | Tidak ada (zod, vite, ioredis, typescript, ethers, @prisma/client masing-masing satu versi)                                                                   |

## Klasifikasi modul

| Modul                                                   | Status                                 | Catatan                                                                    |
| ------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------- |
| `packages/shared` (tipe, schema, logger)                | WORKING                                |                                                                            |
| `packages/config` (validasi env, loopback-only)         | WORKING                                |                                                                            |
| `packages/database` — repository in-memory              | WORKING                                | Dipakai tes                                                                |
| `packages/database` — repository Prisma                 | UNVERIFIED                             | Tidak pernah dijalankan ke Postgres                                        |
| Migrasi `0001`–`0003`                                   | UNVERIFIED                             | Dibuat dengan `prisma migrate diff` dari snapshot; belum pernah di-apply   |
| `packages/x-connectors` — X API resmi                   | WORKING (mock) / UNVERIFIED (live)     | Menunggu kredensial                                                        |
| `packages/x-connectors` — pihak ketiga                  | NEEDS_IMPROVEMENT                      | Kontrak generik; belum dipetakan ke provider nyata                         |
| `packages/x-connectors` — registry, normalisasi, dedupe | WORKING                                |                                                                            |
| `packages/analyzer`                                     | WORKING / NEEDS_IMPROVEMENT            | Berbasis aturan; spesifikasi meminta "AI analyzer" — lapisan LLM belum ada |
| `apps/worker` — scanner, scheduler, recovery            | WORKING                                | Live UNVERIFIED (tanpa Redis)                                              |
| `apps/worker` — bootstrap & shutdown                    | WORKING                                | Diverifikasi dengan proses asli                                            |
| `apps/api` — REST, auth, guard keamanan                 | WORKING                                |                                                                            |
| `apps/api` — Socket.IO realtime                         | UNVERIFIED                             | Tidak ada tes; butuh Redis                                                 |
| `apps/web` — dashboard                                  | WORKING (build) / UNVERIFIED (browser) | Belum pernah dibuka di browser; tidak ada tes UI                           |
| `docker-compose.yml`                                    | UNVERIFIED                             | Docker tidak terpasang                                                     |
| `packages/blockchain`                                   | WORKING                                | Baca saldo native; live UNVERIFIED (tanpa RPC)                             |
| `packages/montra`                                       | MISSING                                | Hanya validasi alamat factory                                              |
| Halaman Klaim Fee / Token Saya                          | MISSING                                | Placeholder jujur, tanpa data palsu                                        |
| Wallet Manager                                          | MISSING                                | Hanya registry watch-only                                                  |
| Financial Accounting                                    | MISSING                                |                                                                            |
| Tes E2E                                                 | MISSING                                |                                                                            |
| Version control (git)                                   | MISSING                                |                                                                            |
| Masalah BROKEN                                          | —                                      | Satu ditemukan (`scan_sessions.provider` selalu null) dan sudah diperbaiki |

## File yang tidak perlu / berlebih

| Item                                                      | Penilaian                                     | Usulan                                                                   |
| --------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `zod` di `apps/worker/package.json`                       | Tidak dipakai                                 | Hapus dependency                                                         |
| `@agen-007/analyzer` di `apps/api/package.json`           | Tidak dipakai                                 | Hapus dependency                                                         |
| `coverage/`, `*/dist/`                                    | Artefak build (sudah di `.gitignore`)         | Biarkan                                                                  |
| `prisma/.history/*.prisma`                                | Dibutuhkan untuk diff migrasi tanpa shadow DB | Pertahankan sampai Postgres tersedia, lalu ganti ke `prisma migrate dev` |
| `memory-repositories.ts`, `memory-x.ts` di paket produksi | Hanya untuk tes                               | Pindah ke subpath `@agen-007/database/testing`                           |

## Duplikasi & konflik

1. **Tipe ganda:** `apps/web/src/lib/api.ts` menulis ulang tipe dari `packages/shared` secara manual → rawan beda versi. Usulan: entry `types`-only di shared yang bisa diimpor web.
2. **Dua saklar "aktif":** `AgentSettings.agentEnabled` (status agen) dan `ScannerFilters.scannerEnabled` (pemindai). Agen bisa tampil "Dijeda" sementara pemindai jalan → membingungkan.
3. **Banyak koneksi Socket.IO:** setiap pemanggilan `useSocketEvent` membuka koneksi sendiri (Monitor membuka 2). Usulan: satu socket bersama.
4. **Peringatan Prisma 7:** `package.json#prisma` deprecated → perlu `prisma.config.ts` sebelum upgrade ke Prisma 7.
5. Tidak ada konflik versi dependency.

## Masalah arsitektur

1. **Interface `Repositories` tunggal** untuk semua modul (settings, wallet, log, X, kandidat, transaksi). Wallet/Montra/Accounting akan membuatnya membengkak. Usulan: repository per modul.
2. **Pertumbuhan data:** `x_posts` dan `x_accounts` tumbuh tanpa batas (dibutuhkan untuk dedupe). Log sudah punya retensi 30 hari; post belum.
3. **Tipe angka untuk uang:** `maxGasGwei Float`, `Transaction.blockNumber Int`. Untuk akuntansi harus `Decimal`/`BigInt`.
4. **Tidak ada `chainId`** di kandidat dan wallet — alamat token ambigu kalau multi-chain.

## Kesiapan untuk modul berikutnya

| Modul                | Yang sudah mendukung                                                   | Yang harus disiapkan dulu                                                                                                            |
| -------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Wallet Manager       | Registry wallet watch-only, flag `watchOnly`, validasi alamat checksum | Desain penyimpanan kunci terenkripsi (tidak pernah plaintext di DB), abstraksi signer di `packages/blockchain`, `chainId` per wallet |
| Montra Integration   | `ChainClient`, batas paket `packages/montra`, konfigurasi factory      | ABI kontrak asli, `chainId` di kandidat, relasi kandidat → token                                                                     |
| Financial Accounting | Tabel `transactions` dasar                                             | Tabel ledger dengan `Decimal`, kolom jumlah/token/gas/fee, sumber harga                                                              |
| Keamanan transaksi   | `actionable: false` di setiap analisis; review hanya mengubah status   | Tabel persetujuan eksplisit per transaksi (bukan status kandidat) sebelum modul trading mana pun                                     |

## Rencana perbaikan berprioritas (menunggu persetujuan)

| Prioritas | Tindakan                                                                                                           | Jenis                |
| --------- | ------------------------------------------------------------------------------------------------------------------ | -------------------- |
| P0        | `git init` + commit awal (tanpa `.env`)                                                                            | Non-destruktif       |
| P0        | Pasang Docker → `db:up` + `db:migrate` → tes integrasi Prisma & scanner ke Postgres/Redis asli                     | Verifikasi           |
| P1        | Upgrade dependency rentan (react-router, socket.io-client, ethers, prisma, zod) di branch terpisah, lalu tes ulang | Dependency           |
| P1        | Hapus 2 dependency tak terpakai                                                                                    | Dependency           |
| P1        | Satukan atau perjelas `agentEnabled` vs `scannerEnabled`                                                           | Struktural           |
| P2        | Tipe bersama untuk web; satu koneksi Socket.IO                                                                     | Refactor             |
| P2        | Pecah `Repositories` per modul; pindahkan repo in-memory ke subpath testing                                        | Struktural           |
| P3        | Sebelum Wallet/Accounting: `Decimal`/`BigInt`, `chainId`, tabel persetujuan transaksi, desain secret store         | Skema (migrasi baru) |
| P4        | Lapisan LLM opsional untuk analyzer; pemetaan provider pihak ketiga nyata; tes E2E Playwright                      | Fitur                |
