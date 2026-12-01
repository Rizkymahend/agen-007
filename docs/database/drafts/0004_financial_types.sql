-- DRAFT — NOT APPLIED. Lives outside prisma/migrations on purpose.
-- Lossless widening of existing columns. Each statement keeps every existing value:
--   INTEGER          -> BIGINT            (widening, exact)
--   DOUBLE PRECISION -> NUMERIC(38,9)      (gwei with wei precision)
--   TIMESTAMP(3)     -> TIMESTAMPTZ(3)     (Prisma writes UTC, so values are read AT TIME ZONE 'UTC')
-- db:migrate flags these as ALTER COLUMN ... TYPE and requires explicit approval + backup.
-- Requires matching app changes in the same release (BigInt/Decimal serialization), see plan.

BEGIN;

-- Financial / chain values
ALTER TABLE "Transaction" ALTER COLUMN "chainId" TYPE BIGINT;
ALTER TABLE "Transaction" ALTER COLUMN "blockNumber" TYPE BIGINT;
ALTER TABLE "AgentSettings" ALTER COLUMN "maxGasGwei" TYPE NUMERIC(38, 9) USING "maxGasGwei"::NUMERIC(38, 9);

-- Timestamps -> TIMESTAMPTZ (values unchanged: stored as UTC instants)
ALTER TABLE "AgentSettings"     ALTER COLUMN "updatedAt"        TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';
ALTER TABLE "Wallet"            ALTER COLUMN "createdAt"        TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';
ALTER TABLE "Wallet"            ALTER COLUMN "updatedAt"        TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';
ALTER TABLE "LogEntry"          ALTER COLUMN "createdAt"        TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';
ALTER TABLE "Transaction"       ALTER COLUMN "createdAt"        TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';
ALTER TABLE x_sources           ALTER COLUMN "lastCheckedAt"    TYPE TIMESTAMPTZ(3) USING "lastCheckedAt" AT TIME ZONE 'UTC';
ALTER TABLE x_sources           ALTER COLUMN "rateLimitResetAt" TYPE TIMESTAMPTZ(3) USING "rateLimitResetAt" AT TIME ZONE 'UTC';
ALTER TABLE x_sources           ALTER COLUMN "createdAt"        TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';
ALTER TABLE x_sources           ALTER COLUMN "updatedAt"        TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';
ALTER TABLE x_accounts          ALTER COLUMN "accountCreatedAt" TYPE TIMESTAMPTZ(3) USING "accountCreatedAt" AT TIME ZONE 'UTC';
ALTER TABLE x_accounts          ALTER COLUMN "firstSeenAt"      TYPE TIMESTAMPTZ(3) USING "firstSeenAt" AT TIME ZONE 'UTC';
ALTER TABLE x_accounts          ALTER COLUMN "lastSeenAt"       TYPE TIMESTAMPTZ(3) USING "lastSeenAt" AT TIME ZONE 'UTC';
ALTER TABLE x_posts             ALTER COLUMN "postedAt"         TYPE TIMESTAMPTZ(3) USING "postedAt" AT TIME ZONE 'UTC';
ALTER TABLE x_posts             ALTER COLUMN "fetchedAt"        TYPE TIMESTAMPTZ(3) USING "fetchedAt" AT TIME ZONE 'UTC';
ALTER TABLE candidates          ALTER COLUMN "createdAt"        TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';
ALTER TABLE candidates          ALTER COLUMN "updatedAt"        TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';
ALTER TABLE candidate_reviews   ALTER COLUMN "createdAt"        TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';
ALTER TABLE scan_sessions       ALTER COLUMN "startedAt"        TYPE TIMESTAMPTZ(3) USING "startedAt" AT TIME ZONE 'UTC';
ALTER TABLE scan_sessions       ALTER COLUMN "finishedAt"       TYPE TIMESTAMPTZ(3) USING "finishedAt" AT TIME ZONE 'UTC';
ALTER TABLE scanner_filters     ALTER COLUMN "updatedAt"        TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';
ALTER TABLE scan_cursors        ALTER COLUMN "updatedAt"        TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- Additive: chain context for addresses that are ambiguous across chains (nullable, no backfill needed)
ALTER TABLE "Wallet"   ADD COLUMN "chainId" BIGINT;
ALTER TABLE candidates ADD COLUMN "chainId" BIGINT;

COMMIT;
