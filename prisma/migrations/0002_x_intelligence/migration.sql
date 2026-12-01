-- CreateEnum
CREATE TYPE "XProviderKind" AS ENUM ('official', 'third_party');

-- CreateEnum
CREATE TYPE "ProviderStatus" AS ENUM ('up', 'degraded', 'down', 'rate_limited', 'disabled');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('running', 'completed', 'partial', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('low', 'medium', 'high', 'critical');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('reviewing', 'accepted', 'rejected');

-- DropTable
DROP TABLE "Candidate";

-- CreateTable
CREATE TABLE "x_sources" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "XProviderKind" NOT NULL,
    "status" "ProviderStatus" NOT NULL DEFAULT 'disabled',
    "lastError" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "rateLimitResetAt" TIMESTAMP(3),
    "requestsOk" INTEGER NOT NULL DEFAULT 0,
    "requestsFailed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "x_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "x_accounts" (
    "id" TEXT NOT NULL,
    "xUserId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "followers" INTEGER,
    "following" INTEGER,
    "postCount" INTEGER,
    "accountCreatedAt" TIMESTAMP(3),
    "verified" BOOLEAN,
    "profileUrl" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "duplicateOfId" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "x_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "x_posts" (
    "id" TEXT NOT NULL,
    "xPostId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL,
    "likes" INTEGER,
    "reposts" INTEGER,
    "replies" INTEGER,
    "quotes" INTEGER,
    "views" INTEGER,
    "url" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "duplicateOfId" TEXT,
    "sourceId" TEXT NOT NULL,
    "scanSessionId" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "x_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidates" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "scanSessionId" TEXT,
    "projectName" TEXT,
    "tokenAddress" TEXT,
    "score" DOUBLE PRECISION NOT NULL,
    "riskLevel" "RiskLevel" NOT NULL,
    "recommendation" TEXT NOT NULL,
    "analysis" JSONB NOT NULL,
    "status" "CandidateStatus" NOT NULL DEFAULT 'new',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_reviews" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scan_sessions" (
    "id" TEXT NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'running',
    "provider" TEXT,
    "trigger" TEXT NOT NULL DEFAULT 'schedule',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "postsFetched" INTEGER NOT NULL DEFAULT 0,
    "newPosts" INTEGER NOT NULL DEFAULT 0,
    "duplicatePosts" INTEGER NOT NULL DEFAULT 0,
    "accountsSeen" INTEGER NOT NULL DEFAULT 0,
    "candidatesCreated" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "scan_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scanner_filters" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "scannerEnabled" BOOLEAN NOT NULL DEFAULT false,
    "keywords" TEXT[],
    "excludedKeywords" TEXT[],
    "monitoredAccounts" TEXT[],
    "excludedAccounts" TEXT[],
    "languages" TEXT[],
    "minFollowers" INTEGER,
    "maxFollowers" INTEGER,
    "minAccountAgeDays" INTEGER,
    "minPosts" INTEGER,
    "scanIntervalSeconds" INTEGER NOT NULL DEFAULT 900,
    "dedupeEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scanner_filters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "x_sources_name_key" ON "x_sources"("name");

-- CreateIndex
CREATE UNIQUE INDEX "x_accounts_xUserId_key" ON "x_accounts"("xUserId");

-- CreateIndex
CREATE INDEX "x_accounts_username_idx" ON "x_accounts"("username");

-- CreateIndex
CREATE INDEX "x_accounts_displayName_idx" ON "x_accounts"("displayName");

-- CreateIndex
CREATE UNIQUE INDEX "x_posts_xPostId_key" ON "x_posts"("xPostId");

-- CreateIndex
CREATE INDEX "x_posts_contentHash_idx" ON "x_posts"("contentHash");

-- CreateIndex
CREATE INDEX "x_posts_postedAt_idx" ON "x_posts"("postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "candidates_postId_key" ON "candidates"("postId");

-- CreateIndex
CREATE INDEX "candidates_status_createdAt_idx" ON "candidates"("status", "createdAt");

-- CreateIndex
CREATE INDEX "candidates_score_idx" ON "candidates"("score");

-- CreateIndex
CREATE INDEX "candidates_riskLevel_idx" ON "candidates"("riskLevel");

-- CreateIndex
CREATE INDEX "candidate_reviews_candidateId_createdAt_idx" ON "candidate_reviews"("candidateId", "createdAt");

-- CreateIndex
CREATE INDEX "scan_sessions_startedAt_idx" ON "scan_sessions"("startedAt");

-- AddForeignKey
ALTER TABLE "x_accounts" ADD CONSTRAINT "x_accounts_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "x_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "x_posts" ADD CONSTRAINT "x_posts_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "x_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "x_posts" ADD CONSTRAINT "x_posts_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "x_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "x_posts" ADD CONSTRAINT "x_posts_scanSessionId_fkey" FOREIGN KEY ("scanSessionId") REFERENCES "scan_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_postId_fkey" FOREIGN KEY ("postId") REFERENCES "x_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "x_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "x_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_scanSessionId_fkey" FOREIGN KEY ("scanSessionId") REFERENCES "scan_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_reviews" ADD CONSTRAINT "candidate_reviews_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

