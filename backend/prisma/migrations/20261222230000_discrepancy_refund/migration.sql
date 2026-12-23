-- Remboursement d'un écart (DUPLICATE / MISSING_PARTNER) : mode utilisé, montant, référence.
CREATE TYPE "RefundMethod" AS ENUM ('MOBILE_MONEY', 'BANK_TRANSFER', 'CASH', 'CHEQUE', 'OTHER');

ALTER TABLE "CampaignDiscrepancy"
  ADD COLUMN "refundMethod" "RefundMethod",
  ADD COLUMN "refundAmount" BIGINT,
  ADD COLUMN "refundReference" TEXT,
  ADD COLUMN "refundedAt" TIMESTAMP(3);

CREATE INDEX "CampaignDiscrepancy_campaignId_refundMethod_idx" ON "CampaignDiscrepancy"("campaignId", "refundMethod");
