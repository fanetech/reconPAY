-- Suivi des versements réels reçus par partenaire (DataSource côté RIGHT).
CREATE TABLE "PartnerSettlementReceipt" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "comment" TEXT,
    "recordedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerSettlementReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PartnerSettlementReceipt_sourceId_idx" ON "PartnerSettlementReceipt"("sourceId");
CREATE INDEX "PartnerSettlementReceipt_campaignId_idx" ON "PartnerSettlementReceipt"("campaignId");
CREATE INDEX "PartnerSettlementReceipt_receivedAt_idx" ON "PartnerSettlementReceipt"("receivedAt");

ALTER TABLE "PartnerSettlementReceipt" ADD CONSTRAINT "PartnerSettlementReceipt_campaignId_fkey"
    FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartnerSettlementReceipt" ADD CONSTRAINT "PartnerSettlementReceipt_sourceId_fkey"
    FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
