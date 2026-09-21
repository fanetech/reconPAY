-- Série temporelle des indicateurs : socle des courbes de tendance et du
-- calibrage des seuils adaptatifs. Alimentée par le cron de recalcul.
CREATE TABLE "IndicatorSnapshot" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "targetId" TEXT,
    "value" DOUBLE PRECISION NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IndicatorSnapshot_pkey" PRIMARY KEY ("id")
);

-- Lecture dominante : la série d'une métrique/cible sur une fenêtre glissante.
CREATE INDEX "IndicatorSnapshot_campaignId_metric_targetId_capturedAt_idx"
    ON "IndicatorSnapshot"("campaignId", "metric", "targetId", "capturedAt");

-- Purge par ancienneté.
CREATE INDEX "IndicatorSnapshot_capturedAt_idx" ON "IndicatorSnapshot"("capturedAt");

ALTER TABLE "IndicatorSnapshot" ADD CONSTRAINT "IndicatorSnapshot_campaignId_fkey"
    FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
