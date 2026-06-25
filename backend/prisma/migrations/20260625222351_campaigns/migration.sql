-- CreateEnum
CREATE TYPE "CampaignType" AS ENUM ('TRANSACTION_SETTLEMENT', 'TRANSACTION_PAYMENT', 'EXTERNAL_VALIDATION', 'VALIDATION_EXPORT');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'IMPORTING', 'READY', 'RUNNING', 'REVIEW', 'CLOSED');

-- CreateEnum
CREATE TYPE "SourceKind" AS ENUM ('CSV', 'EXCEL', 'SQL', 'API');

-- CreateEnum
CREATE TYPE "LedgerSide" AS ENUM ('LEFT', 'RIGHT');

-- CreateEnum
CREATE TYPE "LedgerStatus" AS ENUM ('STAGED', 'LOADED', 'MATCHED', 'UNMATCHED', 'DISCREPANCY');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('STAGED', 'COMMITTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MatchMode" AS ENUM ('GLOBAL', 'BATCH', 'MANUAL');

-- CreateEnum
CREATE TYPE "MatchMethod" AS ENUM ('EXACT', 'TOLERANCE', 'FUZZY_AI', 'MANUAL');

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "CampaignType" NOT NULL,
    "category" TEXT,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "rules" JSONB NOT NULL,
    "stats" JSONB,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataSource" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "kind" "SourceKind" NOT NULL,
    "side" "LedgerSide" NOT NULL,
    "label" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "columnMapping" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'STAGED',
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "report" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "importBatchId" TEXT,
    "side" "LedgerSide" NOT NULL,
    "externalRef" TEXT NOT NULL,
    "matchingKey" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'XOF',
    "valueDate" TIMESTAMP(3) NOT NULL,
    "category" TEXT,
    "counterparty" TEXT,
    "label" TEXT,
    "status" "LedgerStatus" NOT NULL DEFAULT 'STAGED',
    "rawData" JSONB NOT NULL,
    "aiCategory" TEXT,
    "aiRiskScore" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchRun" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "mode" "MatchMode" NOT NULL,
    "scope" JSONB,
    "rulesSnapshot" JSONB NOT NULL,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "discrepancyCount" INTEGER NOT NULL DEFAULT 0,
    "autoMatchRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "triggeredBy" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "MatchRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchResult" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "runId" TEXT,
    "leftEntryId" TEXT,
    "rightEntryId" TEXT,
    "method" "MatchMethod" NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignDiscrepancy" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "leftEntryId" TEXT,
    "rightEntryId" TEXT,
    "type" "DiscrepancyType" NOT NULL,
    "status" "DiscrepancyStatus" NOT NULL DEFAULT 'OPEN',
    "suggestedType" "DiscrepancyType",
    "amountGap" BIGINT,
    "assignedTo" TEXT,
    "resolvedBy" TEXT,
    "validatedBy" TEXT,
    "comment" TEXT,
    "aiSuggestion" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignDiscrepancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Campaign_type_idx" ON "Campaign"("type");

-- CreateIndex
CREATE INDEX "Campaign_status_idx" ON "Campaign"("status");

-- CreateIndex
CREATE INDEX "Campaign_createdAt_idx" ON "Campaign"("createdAt");

-- CreateIndex
CREATE INDEX "DataSource_campaignId_idx" ON "DataSource"("campaignId");

-- CreateIndex
CREATE INDEX "ImportBatch_campaignId_idx" ON "ImportBatch"("campaignId");

-- CreateIndex
CREATE INDEX "ImportBatch_sourceId_idx" ON "ImportBatch"("sourceId");

-- CreateIndex
CREATE INDEX "LedgerEntry_campaignId_side_status_idx" ON "LedgerEntry"("campaignId", "side", "status");

-- CreateIndex
CREATE INDEX "LedgerEntry_campaignId_category_idx" ON "LedgerEntry"("campaignId", "category");

-- CreateIndex
CREATE INDEX "LedgerEntry_matchingKey_idx" ON "LedgerEntry"("matchingKey");

-- CreateIndex
CREATE INDEX "MatchRun_campaignId_idx" ON "MatchRun"("campaignId");

-- CreateIndex
CREATE INDEX "MatchRun_startedAt_idx" ON "MatchRun"("startedAt");

-- CreateIndex
CREATE INDEX "MatchResult_campaignId_idx" ON "MatchResult"("campaignId");

-- CreateIndex
CREATE INDEX "MatchResult_runId_idx" ON "MatchResult"("runId");

-- CreateIndex
CREATE INDEX "CampaignDiscrepancy_campaignId_status_idx" ON "CampaignDiscrepancy"("campaignId", "status");

-- CreateIndex
CREATE INDEX "CampaignDiscrepancy_type_idx" ON "CampaignDiscrepancy"("type");

-- AddForeignKey
ALTER TABLE "DataSource" ADD CONSTRAINT "DataSource_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchRun" ADD CONSTRAINT "MatchRun_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "MatchRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_leftEntryId_fkey" FOREIGN KEY ("leftEntryId") REFERENCES "LedgerEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_rightEntryId_fkey" FOREIGN KEY ("rightEntryId") REFERENCES "LedgerEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignDiscrepancy" ADD CONSTRAINT "CampaignDiscrepancy_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
