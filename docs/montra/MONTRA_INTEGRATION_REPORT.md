# Laporan Integrasi Montra (Elysium) — Agen 007, Fase 7

Tanggal riset: 2026-12-02 (WIB) · fetch dokumentasi & percobaan RPC: 2026-12-01 23:45–23:55 UTC
Sumber: hanya https://montraxyz.com/docs/* dan https://rpc.montraxyz.com. Mode read-only: tanpa wallet, tanpa key, tanpa transaksi.

## 1. Ringkasan

- Semua 8 halaman docs berhasil dibaca (HTTP 200) lewat WebFetch Claude Code. **Salinan di `pages/` bukan verbatim**:
  download skrip (Node) ditolak firewall Vercel (`403`, `x-vercel-mitigated: deny`), download `curl` ditolak kebijakan
  izin lokal, dan WebFetch hanya boleh mengutip pendek. Lihat `pages/README.md`, `fetch-log.json`.
- **Verifikasi on-chain gagal total**: setiap request JSON-RPC ke `https://rpc.montraxyz.com` (eth_chainId, eth_blockNumber,
  eth_getCode, eth_call) dijawab `HTTP 403 {"code":"403","message":"Forbidden"}` (Vercel). Bukti mentah: `onchain.json`.
  Tidak ada yang di-bypass (tanpa spoof User-Agent, tanpa mirror).
- Docs hanya menulis **dua alamat lengkap**: Registry dan Inbox. Semua alamat lain di-resolve dari Registry dan tabel
  `/docs/contracts` di-render di browser ("Loading the addresses from the registry…") → semua alamat lain **UNVERIFIED**.
- ABI JSON resmi ada (`/docs/abis/*.json`, 14 kontrak + `events.json`) tapi 403 untuk skrip → tidak disimpan. Yang disimpan:
  daftar signature (`abis/*.signatures.txt`) beserta sumbernya.

## 2. Jaringan

| Item         | Nilai                            | Status                               | Bukti                                                                     |
| ------------ | -------------------------------- | ------------------------------------ | ------------------------------------------------------------------------- |
| Nama         | Elysium (L2, settle ke HyperEVM) | VERIFIED (docs) / UNVERIFIED (chain) | /docs, /docs/contracts                                                    |
| Chain ID     | 99901 (0x1863d)                  | VERIFIED (docs) / UNVERIFIED (chain) | /docs/contracts, /docs/rpc (`cast mktx --chain 99901`); eth_chainId → 403 |
| Native       | HYPE, 18 desimal                 | VERIFIED (docs)                      | /docs/rpc                                                                 |
| RPC          | https://rpc.montraxyz.com        | VERIFIED (docs); dari mesin ini 403  | /docs/rpc; onchain.json                                                   |
| DEX          | Uniswap v4 resmi di Elysium      | VERIFIED (docs)                      | /docs, /docs/contracts                                                    |
| Block number | —                                | UNVERIFIED                           | eth_blockNumber → 403                                                     |

## 3. Kontrak

Sumber alamat: hanya Registry yang di-hard-code di docs. Yang lain = `Registry.get(bytes32 key)`, key = ASCII nama key
right-padded ke 32 byte (/docs/build: "takes the key's ASCII right-padded to 32 bytes"; key yang belum di-set → alamat nol).
Selector `get(bytes32)` = `0x8eaa6ac0` (dihitung keccak di verify.mjs, self-test keccak lulus).

| Nama                                                           | Alamat                                       | Sumber alamat                                                            | getCode                                     | ABI tersedia?                                        | Status                                  |
| -------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------- | --------------------------------------- |
| Registry (LaunchpadRegistry)                                   | `0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7` | hard-coded, /docs/build & /docs/contracts                                | 403                                         | JSON online (403 ke skrip); signatures.txt ✔         | Alamat VERIFIED (docs), kode UNVERIFIED |
| Inbox (Elysium, di HyperEVM)                                   | `0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff` | hard-coded, /docs/rpc                                                    | tidak dicek (chain HyperEVM, di luar scope) | tidak                                                | Alamat VERIFIED (docs)                  |
| LaunchFactory                                                  | —                                            | `get("factory")`                                                         | —                                           | JSON online; signatures.txt ✔                        | UNVERIFIED                              |
| LaunchHook                                                     | —                                            | `hooks()` / `isKnownHook` di Registry                                    | —                                           | JSON online; sebagian di LaunchRouter.signatures.txt | UNVERIFIED                              |
| LaunchRouter                                                   | —                                            | `get("router")`                                                          | —                                           | JSON online; signatures.txt ✔                        | UNVERIFIED                              |
| LaunchLens                                                     | —                                            | `get("lens")`                                                            | —                                           | JSON online; signatures.txt ✔                        | UNVERIFIED                              |
| QuoteRegistry                                                  | —                                            | `get("quoteRegistry")`                                                   | —                                           | JSON online; hanya event                             | UNVERIFIED                              |
| PoolManager (Uniswap v4)                                       | —                                            | `get("poolManager")`                                                     | —                                           | JSON online                                          | UNVERIFIED                              |
| Token master (LaunchToken)                                     | —                                            | tidak ada key; via `getModuleSet` / event `ModuleSetPublished`           | —                                           | JSON online                                          | UNVERIFIED                              |
| Splitter master (FeeSplitter)                                  | —                                            | sama seperti Token master                                                | —                                           | JSON online                                          | UNVERIFIED                              |
| ProtocolFeeVault                                               | —                                            | `get("protocolVault")`                                                   | —                                           | JSON online                                          | UNVERIFIED                              |
| FeeMarket                                                      | —                                            | `get("feeMarket")`                                                       | —                                           | JSON online                                          | UNVERIFIED                              |
| RouteFiller / BuybackFiller                                    | —                                            | `get("routeFiller")` / `get("buybackFiller")`                            | —                                           | JSON online                                          | UNVERIFIED                              |
| TokenBurner                                                    | —                                            | tidak disebut key-nya                                                    | —                                           | JSON online                                          | UNVERIFIED                              |
| MONTRA token                                                   | —                                            | `get("montra")`                                                          | —                                           | —                                                    | UNVERIFIED                              |
| Custodian, Universal Router, Permit2, V4Quoter, Gateway router | —                                            | key `custodian`, `universalRouter`, `permit2`, `quoter`, `gatewayRouter` | —                                           | —                                                    | UNVERIFIED                              |
| Governor (Safe), Treasury (Safe)                               | —                                            | hanya di tabel client-rendered                                           | —                                           | —                                                    | UNVERIFIED                              |

Catatan: ABI Registry punya konstanta `FACTORY()`, `LENS()`, `ROUTER()`, … (bytes32) tapi tidak ada untuk `universalRouter`,
`permit2`, `quoter`. Nilai konstanta itu belum terbaca, jadi encoding ASCII belum terbukti on-chain.

## 4. Method & event terdokumentasi (ringkas; lengkap di `abis/`)

| Kontrak                                                                 | Method                                                                                                                                                                                                         | Event utama                                                                        |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Registry                                                                | `get(bytes32) view returns (address)`, `hooks() returns (address[])`, `isKnownHook(address) returns (bool)`, `owner()`, `set(bytes32,address)`, `addHook(address)`                                             | `AddressSet`, `HookAdded`                                                          |
| LaunchFactory                                                           | `launch(LaunchParams) payable returns (address token, PoolId poolId)` (selector 0x579ba2d5), `configCount`, `getConfig`, `getModuleSet`, `launchFee`, `launchEnabled`, `predictTokenAddress`, `deploySplitter` | `TokenLaunched`, `FeeSplitterDeployed`, `ConfigPublished`, `ModuleSetPublished`, … |
| LaunchRouter                                                            | `quoteExactIn(PoolKey,bool,uint128) returns (uint256)`, `swapExactIn(ExactIn) payable returns (uint256)`                                                                                                       | `Swapped`                                                                          |
| LaunchLens                                                              | `tokenView`, `poolView`, `seedPreview`, `graduationProgress`, `lpLineProgress`, `lpLineHeld`, `feeBreakdown`, `buyFeeSchedule`, `creatorClaimable`, `rewardView`, `earnedMany`                                 | —                                                                                  |
| LaunchHook                                                              | `poolKey(bytes32)`, `poolConfig(poolId)`, `currentBuyFeeRate(poolId)` (signature lengkap NOT SEEN)                                                                                                             | `PoolRegistered`, `PoolSeeded`, `FeeAccrued`, `Graduated`, `LpFeeActivated`, …     |
| LaunchToken / FeeSplitter / Vault / FeeMarket / Fillers / QuoteRegistry | (method tidak tercatat)                                                                                                                                                                                        | lihat `abis/events.signatures.txt`                                                 |

Struct yang belum lengkap: `Profile`, `Permit`, `LaunchConfig`, `ModuleSet`, `Seed`, `RewardView`, sisa `PoolView` → NOT SEEN.

## 5. Alur

**Launch** (/docs/launching; /docs/reference) — satu transaksi atomik, `LaunchFactory.launch(LaunchParams p)`:

1. `LaunchToken.initialize` (token = clone Token master; 18 desimal; supply 1e9–1e15 token; tanpa owner/mint/tax/pause).
2. `LaunchHook.register` (terms pool: tier fee 1/2/3/5/10%, penerima fee, anti-snipe).
3. `PoolManager.initialize` (pool Uniswap v4; PoolKey `fee` 0x800000 dinamis, `tickSpacing` 200 per /docs/build).
4. `LaunchHook.seed` (100% supply ke pool, liquidity terkunci; hook tidak punya fungsi remove).
5. Opsional `PoolManager.swap` = first buy kreator (`firstBuyAmount`, `firstBuyMinOut`).
6. Event `TokenLaunched` (first buy di-log sebelum event ini — /docs/events). Gagal satu langkah = revert semua.
   Metadata di-upload dulu ke `https://api.montraxyz.com/api/metadata/image` dan `/api/metadata` (/docs/build).

**Trading/quote** (/docs/trading, /docs/build): tanpa bonding curve, tanpa migrasi. Quote: `LaunchRouter.quoteExactIn` atau
V4Quoter; swap: `LaunchRouter.swapExactIn` atau Universal Router `execute` (V4_SWAP 0x10) + Permit2 `approve`. Swap harus
terisi penuh (`PartialFillRejected`), donasi ditolak, hookData kosong. Fee yang ditampilkan: `LaunchLens.feeBreakdown(hook,poolId).total`;
fee saat ini `poolConfig(poolId).totalFeePips` (hanya bisa turun). Milestone: graduation 16.8× harga awal, LP line 142.6× (+10 menit).
Gas ±140–250k (buy), 140–210k (sell) via LaunchRouter.

**Fee** (/docs/fees): satu fee per trade, sama untuk buy/sell, dibayar dalam quote asset. Protokol 0.4% di semua tier; sisanya
kreator, dan setelah LP line sebagian ke LP (Experimental). Contoh tier 2%: kreator 1.6% (sebelum line) / 1.3% (sesudah), LP 0.3%.
Anti-snipe: buy mulai ≤99% lalu turun ke fee pool dalam ≤30 menit; premi ke sisi kreator; sell tidak kena.

## 6. Batasan RPC forwarding (/docs/rpc)

RPC hanya meneruskan transaksi Montra yang sudah ditandatangani wallet ke inbox Elysium di HyperEVM (Montra membayar gas HyperEVM):
panggilan ke factory / hook yang dikenal Registry / token & splitter Montra / quote asset-nya; `LaunchRouter.swapExactIn` untuk
pool ber-hook Montra; Universal Router `execute` yang benar-benar trade pool Montra (≤6 command, 8 action, 4 hop); Permit2
`approve` untuk Universal Router; ArbSys `withdrawEth`; transfer HYPE tanpa calldata (≤100k gas). Lainnya ditolak `scope` (-32003).
Limit: per akun 10/menit, 1.500/hari, 4 in-flight; tx ≤8 KiB, gas ≤32M; read 6.000/menit per koneksi; getLogs ≤10.000 blok.
Transaksi bisa dibaca pihak lain sebelum dieksekusi (front-running mungkin). Jalur lain: `sendL2Message` langsung ke Inbox di HyperEVM.

## 7. UNVERIFIED & cara memverifikasi

| Item                                                       | Yang dibutuhkan                                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Chain ID, block, getCode Registry                          | RPC yang tidak 403 dari mesin ini (jalankan `node verify.mjs` dari jaringan lain/IP lain, atau minta allow-list ke Montra)    |
| Semua alamat selain Registry & Inbox                       | `verify.mjs` sukses (sudah memanggil `get()` untuk 14 key, encoding ASCII dulu, lalu keccak sebagai fallback, plus `hooks()`) |
| Encoding key ASCII                                         | baca `FACTORY()` dll. di Registry dan cocokkan                                                                                |
| ABI JSON verbatim (15 file)                                | download manual lewat browser dari `/docs/abis/*.json`, simpan ke `abis/`, cek dengan signatures.txt                          |
| Salinan halaman verbatim                                   | simpan manual dari browser, atau `/docs/<page>.md` dari jaringan yang tidak diblokir                                          |
| Struct Profile/Permit/LaunchConfig/ModuleSet/sisa PoolView | ABI JSON LaunchFactory/LaunchLens                                                                                             |
| Tabel alamat /docs/contracts, Governor/Treasury Safe       | render di browser lalu cocokkan dengan hasil Registry on-chain                                                                |

## 8. Risiko integrasi

- Alamat harus selalu di-resolve dari Registry (bisa diganti owner lewat `set`; ada event `AddressSet`) → jangan hard-code selain Registry, pantau `AddressSet`.
- Registry punya owner (dari daftar ABI: `owner`/`pendingOwner`/`acceptOwnership`, `renounceOwnership` pure + error `OwnershipCannotBeRenounced` — dibaca dari ABI, perilaku on-chain belum dicek) → admin bisa ubah alamat dan menambah hook; validasi hook pakai `isKnownHook`.
- RPC Montra hanya meneruskan tipe transaksi tertentu dan memakai rate limit ketat, plus firewall Vercel yang sudah memblokir klien ini.
  Jangan jadikan satu-satunya jalur.
- Mempool terbuka (dokumen menyatakan send bisa dibaca sebelum dieksekusi) → pakai `minAmountOut`/deadline.
- Fee dinamis + anti-snipe sampai 99% di awal → selalu baca `feeBreakdown`/`buyFeeSchedule` sebelum buy; buy >10% butuh persetujuan anti-snipe.
- LP fee berlabel "Experimental"; terms per pool harus dibaca dari chain, jangan hard-code tier.
- Withdraw ke HyperEVM ≈6 hari (finality 483.840 blok).

## File

`pages/*.md` (bukan verbatim, lihat README) · `abis/*.signatures.txt` (+README) · `verify.mjs` · `onchain.json` (403 mentah) ·
`fetch-docs.mjs` · `fetch-log.json` (403 mentah dari montraxyz.com)

STATUS: PARTIAL — Firewall Vercel memblokir RPC (HTTP 403), jadi tidak ada verifikasi on-chain. Firewall yang sama memblokir download skrip, jadi tidak ada salinan halaman verbatim dan tidak ada ABI JSON. Isi docs sudah dicatat dengan sumbernya; semua alamat selain Registry & Inbox UNVERIFIED.
