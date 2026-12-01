-- DRAFT — NOT APPLIED. Specification for future Wallet Manager / Accounting tables.
-- Purely additive (CREATE only). No wallet functionality exists that writes to these yet.
-- Conventions:
--   raw on-chain quantities  NUMERIC(78,0)  (fits uint256: 2^256-1 has 78 digits)
--   decimal money values     NUMERIC(38,18)
--   chain ids / blocks       BIGINT
--   hashes / addresses       TEXT with format CHECKs
--   all timestamps           TIMESTAMPTZ
-- Key material is NEVER stored: wallets hold only a `key_reference` pointing to an external
-- secret store / signer.

BEGIN;

CREATE TABLE master_wallets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id       BIGINT NOT NULL CHECK (chain_id > 0),
  address        TEXT   NOT NULL CHECK (address ~ '^0x[0-9a-fA-F]{40}$'),
  label          TEXT   NOT NULL,
  custody_type   TEXT   NOT NULL CHECK (custody_type IN ('watch_only', 'external_signer', 'hardware')),
  key_reference  TEXT,  -- pointer into a secret store; never the key itself
  status         TEXT   NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'retired')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chain_id, address)
);

CREATE TABLE execution_wallets (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_wallet_id    UUID   NOT NULL REFERENCES master_wallets (id),
  chain_id            BIGINT NOT NULL CHECK (chain_id > 0),
  address             TEXT   NOT NULL CHECK (address ~ '^0x[0-9a-fA-F]{40}$'),
  label               TEXT   NOT NULL,
  key_reference       TEXT,
  per_tx_limit_raw    NUMERIC(78, 0) NOT NULL CHECK (per_tx_limit_raw >= 0),
  daily_limit_raw     NUMERIC(78, 0) NOT NULL CHECK (daily_limit_raw >= per_tx_limit_raw),
  status              TEXT   NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'retired')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chain_id, address)
);

-- Every value-moving action needs a human decision recorded here first.
CREATE TABLE transaction_approvals (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            TEXT   NOT NULL CHECK (kind IN ('allocation', 'return', 'trade', 'claim_fee')),
  chain_id        BIGINT NOT NULL CHECK (chain_id > 0),
  from_address    TEXT   NOT NULL CHECK (from_address ~ '^0x[0-9a-fA-F]{40}$'),
  to_address      TEXT   NOT NULL CHECK (to_address ~ '^0x[0-9a-fA-F]{40}$'),
  token_address   TEXT   CHECK (token_address ~ '^0x[0-9a-fA-F]{40}$'), -- NULL = native coin
  amount_raw      NUMERIC(78, 0) NOT NULL CHECK (amount_raw >= 0),
  payload         JSONB  NOT NULL,           -- the exact unsigned transaction shown to the approver
  payload_hash    TEXT   NOT NULL CHECK (payload_hash ~ '^0x[0-9a-f]{64}$'),
  candidate_id    TEXT   REFERENCES candidates (id), -- context only; never sufficient on its own
  reason          TEXT   NOT NULL DEFAULT '',
  requested_by    TEXT   NOT NULL,
  requested_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  status          TEXT   NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'executed')),
  decided_by      TEXT,
  decided_at      TIMESTAMPTZ,
  executed_tx_hash TEXT CHECK (executed_tx_hash ~ '^0x[0-9a-f]{64}$'),
  CHECK (expires_at > requested_at),
  -- approved/rejected/executed rows must name the human who decided
  CHECK (status IN ('pending', 'expired') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status <> 'executed' OR executed_tx_hash IS NOT NULL)
);
CREATE INDEX transaction_approvals_status_idx ON transaction_approvals (status, expires_at);

CREATE TABLE capital_allocations (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_wallet_id     UUID   NOT NULL REFERENCES master_wallets (id),
  execution_wallet_id  UUID   NOT NULL REFERENCES execution_wallets (id),
  chain_id             BIGINT NOT NULL,
  token_address        TEXT   CHECK (token_address ~ '^0x[0-9a-fA-F]{40}$'),
  token_decimals       SMALLINT NOT NULL CHECK (token_decimals BETWEEN 0 AND 36),
  amount_raw           NUMERIC(78, 0) NOT NULL CHECK (amount_raw > 0),
  approval_id          UUID   NOT NULL REFERENCES transaction_approvals (id),
  tx_hash              TEXT   UNIQUE CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  status               TEXT   NOT NULL DEFAULT 'planned'
                       CHECK (status IN ('planned', 'sent', 'confirmed', 'failed', 'cancelled')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at         TIMESTAMPTZ
);

CREATE TABLE capital_returns (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_wallet_id  UUID   NOT NULL REFERENCES execution_wallets (id),
  master_wallet_id     UUID   NOT NULL REFERENCES master_wallets (id),
  allocation_id        UUID   REFERENCES capital_allocations (id),
  chain_id             BIGINT NOT NULL,
  token_address        TEXT   CHECK (token_address ~ '^0x[0-9a-fA-F]{40}$'),
  token_decimals       SMALLINT NOT NULL CHECK (token_decimals BETWEEN 0 AND 36),
  amount_raw           NUMERIC(78, 0) NOT NULL CHECK (amount_raw > 0),
  approval_id          UUID   NOT NULL REFERENCES transaction_approvals (id),
  tx_hash              TEXT   UNIQUE CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  status               TEXT   NOT NULL DEFAULT 'planned'
                       CHECK (status IN ('planned', 'sent', 'confirmed', 'failed', 'cancelled')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at         TIMESTAMPTZ
);

CREATE TABLE wallet_reconciliation (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id        BIGINT NOT NULL,
  wallet_address  TEXT   NOT NULL CHECK (wallet_address ~ '^0x[0-9a-fA-F]{40}$'),
  token_address   TEXT   CHECK (token_address ~ '^0x[0-9a-fA-F]{40}$'),
  block_number    BIGINT NOT NULL CHECK (block_number >= 0),
  expected_raw    NUMERIC(78, 0) NOT NULL,   -- from the ledger
  observed_raw    NUMERIC(78, 0) NOT NULL,   -- read from chain at block_number
  difference_raw  NUMERIC(78, 0) GENERATED ALWAYS AS (observed_raw - expected_raw) STORED,
  status          TEXT   NOT NULL CHECK (status IN ('matched', 'mismatch', 'resolved')),
  notes           TEXT   NOT NULL DEFAULT '',
  checked_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'matched' OR observed_raw = expected_raw)
);

-- Append-only: one row per on-chain swap event; corrections are new rows, never edits.
CREATE TABLE trade_ledger (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at          TIMESTAMPTZ NOT NULL,
  chain_id             BIGINT NOT NULL,
  block_number         BIGINT NOT NULL,
  tx_hash              TEXT   NOT NULL CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index            INTEGER NOT NULL CHECK (log_index >= 0),
  wallet_address       TEXT   NOT NULL CHECK (wallet_address ~ '^0x[0-9a-fA-F]{40}$'),
  side                 TEXT   NOT NULL CHECK (side IN ('buy', 'sell')),
  token_address        TEXT   NOT NULL CHECK (token_address ~ '^0x[0-9a-fA-F]{40}$'),
  token_decimals       SMALLINT NOT NULL CHECK (token_decimals BETWEEN 0 AND 36),
  token_amount_raw     NUMERIC(78, 0) NOT NULL CHECK (token_amount_raw > 0),
  quote_token_address  TEXT   CHECK (quote_token_address ~ '^0x[0-9a-fA-F]{40}$'),
  quote_decimals       SMALLINT NOT NULL CHECK (quote_decimals BETWEEN 0 AND 36),
  quote_amount_raw     NUMERIC(78, 0) NOT NULL CHECK (quote_amount_raw >= 0),
  gas_fee_native_raw   NUMERIC(78, 0) NOT NULL CHECK (gas_fee_native_raw >= 0),
  approval_id          UUID   NOT NULL REFERENCES transaction_approvals (id),
  recorded_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chain_id, tx_hash, log_index)
);
CREATE INDEX trade_ledger_wallet_idx ON trade_ledger (wallet_address, occurred_at);

CREATE TABLE fee_income_records (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id         BIGINT NOT NULL,
  source           TEXT   NOT NULL CHECK (source IN ('montra_creator_fee', 'other')),
  token_address    TEXT   NOT NULL CHECK (token_address ~ '^0x[0-9a-fA-F]{40}$'),
  fee_token_address TEXT  CHECK (fee_token_address ~ '^0x[0-9a-fA-F]{40}$'), -- NULL = native
  fee_decimals     SMALLINT NOT NULL CHECK (fee_decimals BETWEEN 0 AND 36),
  amount_raw       NUMERIC(78, 0) NOT NULL CHECK (amount_raw > 0),
  tx_hash          TEXT   NOT NULL CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index        INTEGER NOT NULL CHECK (log_index >= 0),
  block_number     BIGINT NOT NULL,
  approval_id      UUID   REFERENCES transaction_approvals (id),
  claimed_at       TIMESTAMPTZ NOT NULL,
  recorded_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chain_id, tx_hash, log_index)
);

CREATE TABLE operating_expenses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category     TEXT NOT NULL CHECK (category IN ('gas', 'data_api', 'infrastructure', 'other')),
  description  TEXT NOT NULL,
  amount       NUMERIC(38, 18) NOT NULL CHECK (amount >= 0),
  currency     TEXT NOT NULL,             -- ISO 4217 (USD, IDR) or token symbol
  chain_id     BIGINT,
  tx_hash      TEXT CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  incurred_at  TIMESTAMPTZ NOT NULL,
  recorded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pnl_records (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_start     TIMESTAMPTZ NOT NULL,
  period_end       TIMESTAMPTZ NOT NULL,
  basis_currency   TEXT NOT NULL,
  method           TEXT NOT NULL CHECK (method IN ('fifo', 'average_cost')),
  realized         NUMERIC(38, 18) NOT NULL,
  unrealized       NUMERIC(38, 18) NOT NULL,
  fee_income       NUMERIC(38, 18) NOT NULL,
  operating_costs  NUMERIC(38, 18) NOT NULL,
  gas_costs        NUMERIC(38, 18) NOT NULL,
  net              NUMERIC(38, 18) GENERATED ALWAYS AS
                     (realized + unrealized + fee_income - operating_costs - gas_costs) STORED,
  inputs_hash      TEXT NOT NULL,          -- hash of ledger rows used, for reproducibility
  computed_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_end > period_start),
  UNIQUE (period_start, period_end, basis_currency, method)
);

-- Ledgers are append-only at the database level.
CREATE FUNCTION forbid_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; insert a correcting row instead', TG_TABLE_NAME;
END $$;
CREATE TRIGGER trade_ledger_append_only BEFORE UPDATE OR DELETE ON trade_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();
CREATE TRIGGER fee_income_append_only BEFORE UPDATE OR DELETE ON fee_income_records
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

COMMIT;
