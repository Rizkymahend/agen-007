# Financial Schema Plan (draft, not applied)

Status: **plan + verified draft SQL**. Nothing here is in `prisma/migrations`, so `npm run db:migrate` will not apply it. No wallet, trading or accounting code exists yet.

## 1. Existing columns that need better types

| Table.column                      | Now                | Target                         | Why                                                             | Conversion                                                                          |
| --------------------------------- | ------------------ | ------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `AgentSettings.maxGasGwei`        | `DOUBLE PRECISION` | `NUMERIC(38,9)`                | Float rounding on money-like values; 9 decimals = wei precision | `USING ::NUMERIC(38,9)` — lossless for current values                               |
| `Transaction.chainId`             | `INTEGER`          | `BIGINT`                       | Chain ids can exceed 2³¹                                        | Widening, exact                                                                     |
| `Transaction.blockNumber`         | `INTEGER`          | `BIGINT`                       | Fast chains pass 2³¹ blocks                                     | Widening, exact                                                                     |
| `Transaction.hash`, all addresses | `TEXT`             | `TEXT` (+ CHECK in new tables) | Already correct                                                 | —                                                                                   |
| All `DateTime` columns (22)       | `TIMESTAMP(3)`     | `TIMESTAMPTZ(3)`               | Unambiguous instants                                            | `USING col AT TIME ZONE 'UTC'` — Prisma already writes UTC, so values are unchanged |
| `Wallet`, `candidates`            | no chain           | `+ chainId BIGINT NULL`        | Same address can exist on several chains                        | Additive, nullable                                                                  |
| `candidates.score`                | `DOUBLE PRECISION` | keep                           | Not a financial value                                           | —                                                                                   |

Draft: [`drafts/0004_financial_types.sql`](drafts/0004_financial_types.sql).

## 2. New tables (specification)

Draft: [`drafts/0005_financial_tables.sql`](drafts/0005_financial_tables.sql). Conventions: raw on-chain amounts `NUMERIC(78,0)` (uint256), decimal money `NUMERIC(38,18)`, chain ids and blocks `BIGINT`, hashes/addresses `TEXT` with format `CHECK`s, all times `TIMESTAMPTZ`.

| Table                   | Purpose                               | Key safety rules                                                                                                                                                             |
| ----------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `master_wallets`        | Treasury wallets                      | `custody_type ∈ {watch_only, external_signer, hardware}`; only a `key_reference` to an external secret store — **never key material**                                        |
| `execution_wallets`     | Hot wallets funded from a master      | Per-tx and daily limits (`daily ≥ per_tx`)                                                                                                                                   |
| `transaction_approvals` | Human gate before any value moves     | Approved/rejected/executed rows **must** have `decided_by` + `decided_at`; mandatory `expires_at`; exact unsigned payload + hash stored; link to a candidate is context only |
| `capital_allocations`   | Master → execution transfers          | Requires `approval_id`                                                                                                                                                       |
| `capital_returns`       | Execution → master transfers          | Requires `approval_id`                                                                                                                                                       |
| `wallet_reconciliation` | Ledger vs on-chain balance at a block | `difference_raw` generated; `matched` only if equal                                                                                                                          |
| `trade_ledger`          | One row per swap event                | **Append-only** (trigger blocks UPDATE/DELETE); unique `(chain_id, tx_hash, log_index)`; requires `approval_id`                                                              |
| `fee_income_records`    | Creator fees claimed (e.g. Montra)    | **Append-only**; unique per log                                                                                                                                              |
| `operating_expenses`    | Gas, data APIs, infrastructure        | Non-negative amounts with currency                                                                                                                                           |
| `pnl_records`           | Period P&L snapshots                  | `net` generated from components; `inputs_hash` for reproducibility; unique per period/method                                                                                 |

## 3. Verification already done

`node scripts/verify-financial-drafts.mjs` creates a throwaway database, applies `0001–0003`, seeds sample rows, applies both drafts and checks:

- every sample value is byte-identical before/after `0004` (gwei, chain id, block number, three timestamps);
- no `TIMESTAMP WITHOUT TIME ZONE` columns remain;
- `0005` creates all 10 tables; `NUMERIC(78,0)` holds 2²⁵⁶−1;
- constraints reject: approval marked approved without a decider, invalid address, unknown custody type;
- `trade_ledger` rejects UPDATE and DELETE.

Result: 11/11 checks passed. The throwaway database is dropped afterwards.

## 4. Rollout plan (needs approval per step)

1. **Code first, same release as 0004:** Prisma returns `bigint` for BIGINT and `Decimal` for NUMERIC, and `JSON.stringify` throws on `bigint`. Convert at the repository boundary (`bigint`/`Decimal` → decimal string in API responses), add `@db.Timestamptz(3)`, `@db.Decimal(38,9)`, `BigInt` to `schema.prisma`, and cover it with integration tests.
2. **Apply 0004** with `ALLOW_DESTRUCTIVE_MIGRATION=<name> npm run db:migrate` (the guard flags `ALTER COLUMN … TYPE`; a backup is taken automatically). Rows are rewritten under an exclusive lock — trivial at current table sizes.
3. **Apply 0005** only when the Wallet Manager implementation plan is approved. It is purely additive.
4. Generate the real migration files with `npm run db:migration:new -- <name>` (shadow database, never `migrate dev`) and confirm `npm run db:verify` reports no drift.
