-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CandidateStatus" ADD VALUE 'analyzing';
ALTER TYPE "CandidateStatus" ADD VALUE 'pending_review';
ALTER TYPE "CandidateStatus" ADD VALUE 'duplicate';
ALTER TYPE "CandidateStatus" ADD VALUE 'unverified';
ALTER TYPE "CandidateStatus" ADD VALUE 'archived';

-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "aiAnalyzedAt" TIMESTAMP(3),
ADD COLUMN     "aiDecision" TEXT,
ADD COLUMN     "aiRiskScore" INTEGER,
ADD COLUMN     "aiScore" INTEGER,
ADD COLUMN     "aiStatus" TEXT,
ADD COLUMN     "authorizationStatus" TEXT NOT NULL DEFAULT 'unverified';

-- CreateTable
CREATE TABLE "ai_analyses" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "cacheKey" TEXT,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "output" JSONB,
    "errors" TEXT[],
    "costMicroUsd" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_usage" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "candidateId" TEXT,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_analyses_cacheKey_key" ON "ai_analyses"("cacheKey");

-- CreateIndex
CREATE INDEX "ai_analyses_candidateId_createdAt_idx" ON "ai_analyses"("candidateId", "createdAt");

-- CreateIndex
CREATE INDEX "api_usage_provider_createdAt_idx" ON "api_usage"("provider", "createdAt");

-- AddForeignKey
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

