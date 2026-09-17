-- Retrait des types de campagne EXTERNAL_VALIDATION et VALIDATION_EXPORT :
-- seuls les rapprochements Transaction ↔ Règlement et Transaction ↔ Paiement
-- sont conservés. PostgreSQL ne sait pas retirer une valeur d'un enum : on
-- recrée le type et on bascule la colonne.
-- Prérequis : aucune campagne ne porte l'un des deux types retirés.
ALTER TYPE "CampaignType" RENAME TO "CampaignType_old";

CREATE TYPE "CampaignType" AS ENUM ('TRANSACTION_SETTLEMENT', 'TRANSACTION_PAYMENT');

ALTER TABLE "Campaign"
  ALTER COLUMN "type" TYPE "CampaignType"
  USING ("type"::text::"CampaignType");

DROP TYPE "CampaignType_old";
