# Security Remediation Report — Agen 007

Tanggal: 2026-12-02 · Hasil akhir: **`npm audit` → found 0 vulnerabilities** (dari 18: 2 critical, 10 high, 6 moderate). `npm audit fix --force` tidak dipakai.

## Temuan awal

| Paket                                                      | Terpasang            | Rentan                          | Advisory                                                                                                   | Jalur                                                                  | Prod/dev           |
| ---------------------------------------------------------- | -------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------ |
| `vitest`                                                   | 3.2.7                | <4.1.11 / <4.1.12               | GHSA-82fw-gwwq-j7x9 (path traversal), GHSA-qxg6-89mg-rqv8 (code injection)                                 | langsung                                                               | dev — **critical** |
| `tinypool`                                                 | (via vitest)         | ≤2.1.0 / <2.1.2                 | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr (prototype pollution → RCE)                                       | vitest                                                                 | dev — **critical** |
| `@vitest/mocker`                                           | (via vitest)         | <4.1.12                         | sama dengan vitest                                                                                         | vitest                                                                 | dev                |
| `@vitest/coverage-v8`, `test-exclude`, `glob`, `minimatch` | 3.2.7 …              | glob <13.0.7, minimatch <11.0.1 | GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4                                              | coverage-v8                                                            | dev                |
| `ws`                                                       | 8.21.0, 8.21.3       | 8.0.0–<8.23.0                   | GHSA-37g9-w4hg-h9qr (DoS pong)                                                                             | `ethers` (pin 8.21.0), `socket.io-client → engine.io-client` (~8.21.0) | **prod**           |
| `ethers`, `engine.io-client`, `socket.io-client`           | 6.17.0, 6.6.8, 4.8.4 | (karena `ws`)                   | —                                                                                                          | langsung / transitif                                                   | prod               |
| `react-router` / `react-router-dom`                        | 6.30.6               | <7.18.0 / <7.18.3               | GHSA-wrjc-x8rr-h8h6 (open redirect), GHSA-337j-9hxr-rhxg, GHSA-7m2v-44vx-v55w, GHSA-x8j4-g9rr-8j87 (ReDoS) | web                                                                    | **prod**           |
| `zod`                                                      | 3.25.76              | <4.6.6                          | GHSA-mrhx-c7xc-m3w5 (memory exhaustion pada koleksi besar)                                                 | 5 workspace                                                            | **prod**           |
| `prisma`, `@prisma/config`                                 | 6.19.3               | —                               | via `deepmerge-ts` <8.0.0 (GHSA-ggr8-5vv4-36mx), `effect` ≤3.22.0 (GHSA-7589-6fvf-x4pw)                    | CLI                                                                    | dev/CLI            |

## Keputusan per sumber

| Sumber           | Saran `npm audit`                                      | Yang dilakukan                                                    | Alasan / risiko breaking                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| prisma           | `audit fix` = **downgrade** prisma ke 6.12.0           | **Ditolak.** `overrides`: `effect ^3.22.5`, `deepmerge-ts ^8.0.2` | Downgrade membuat CLI ≠ `@prisma/client` 6.19.3. `effect` tetap 3.x (minor). `deepmerge-ts` 8 hanya dipakai pemuat konfigurasi CLI; diverifikasi: `validate`, `generate`, `migrate status`, `migrate diff` jalan |
| ws               | **downgrade** ethers ke v5 dan socket.io-client ke 4.2 | **Ditolak.** `overrides`: `ws ^8.23.1`                            | Downgrade major salah arah. `ws` 8.21 → 8.23 adalah semver-minor; API tidak berubah                                                                                                                              |
| react-router-dom | 7.18.7 (major)                                         | Upgrade ke 7.18.7                                                 | API yang dipakai (`BrowserRouter`, `Routes`, `Route`, `NavLink`, `Link`, `Navigate`, `Outlet`, `useParams`, `useNavigate`) tidak berubah di v7; typecheck & build web lulus tanpa perubahan kode                 |
| zod              | 4.6.7 (major)                                          | Upgrade ke 4.6.7 di 5 workspace                                   | Pesan error bawaan v4 berbeda, tapi API memformat dari `path`; tidak ada API v3-only yang dipakai. Build `--force` bersih; 92+11 tes lulus tanpa perubahan kode                                                  |
| vitest           | 5.1.2 (major)                                          | Upgrade vitest + coverage-v8 ke 5.1.2                             | Dev saja. Konfigurasi kita sederhana; semua tes lulus. Cara hitung coverage berubah (branch % turun karena metode baru, bukan karena tes berkurang)                                                              |

## Masalah yang muncul saat remediasi (dan perbaikannya)

1. **Override `ws` tidak langsung berlaku** — entri lockfile lama berstatus `invalid`. Entri usang dihapus dan di-resolve ulang.
2. **`engine.io-client` sempat hilang dari pohon dependensi** akibat langkah di atas (unit test tetap hijau karena tidak menyentuh socket.io-client). Tertangkap oleh typecheck web; `socket.io-client` di-resolve ulang → `engine.io-client` 6.6.8 kembali. `npm ls --all` kini exit 0 tanpa `missing`/`invalid`.

## Dependency yang dihapus (setelah verifikasi referensi = 0)

| Workspace     | Paket                                       | Cek                                        |
| ------------- | ------------------------------------------- | ------------------------------------------ |
| `apps/worker` | `zod`                                       | `grep "from 'zod'" apps/worker/src` → 0    |
| `apps/api`    | `@agen-007/analyzer` (+ referensi tsconfig) | `grep @agen-007/analyzer apps/api/src` → 0 |

## Kontrol keamanan lain di P1

| Kontrol             | Status                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script DB berbahaya | `db:migrate:dev` (`prisma migrate dev`, bisa menawarkan reset) **dihapus**. Tidak ada script yang memanggil `migrate reset`                                             |
| Migrasi destruktif  | `db:migrate` menolak `DROP TABLE/COLUMN/SCHEMA/TYPE`, `TRUNCATE`, `DELETE FROM`, `ALTER COLUMN … TYPE` kecuali `ALLOW_DESTRUCTIVE_MIGRATION=<nama>`; selalu backup dulu |
| Injeksi lewat shell | Script `db:*` menjalankan Prisma CLI dan `docker` **tanpa shell** (sebelumnya `npx` dengan `shell: true` menyambung argumen berisi `DATABASE_URL` tanpa escape)         |
| Lockfile            | `npm ls --all` exit 0; `package-lock.json` di-commit                                                                                                                    |

## Verifikasi

`npm audit` 0 · `npm run lint` exit 0 · `npm run typecheck` exit 0 · `npm run build` exit 0 (dari build bersih, tsbuildinfo dihapus) · `npm run test` 92/92 · `npm run test:integration` 11/11 di Postgres + Redis asli.
