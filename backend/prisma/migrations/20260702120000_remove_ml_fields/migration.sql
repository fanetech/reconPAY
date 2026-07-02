-- Recentrage du thème : retrait des champs liés à l'apprentissage automatique.
-- Les alertes sont désormais générées par le moteur de règles/seuils.

-- AlterTable
ALTER TABLE "Alert" DROP COLUMN "score";

-- AlterTable
ALTER TABLE "CampaignDiscrepancy" DROP COLUMN "aiSuggestion";

-- AlterTable
ALTER TABLE "LedgerEntry" DROP COLUMN "aiCategory",
DROP COLUMN "aiRiskScore",
ADD COLUMN     "riskScore" DOUBLE PRECISION;
