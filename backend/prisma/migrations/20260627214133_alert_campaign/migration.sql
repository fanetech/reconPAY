-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "campaignId" TEXT;

-- CreateIndex
CREATE INDEX "Alert_campaignId_status_idx" ON "Alert"("campaignId", "status");

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
