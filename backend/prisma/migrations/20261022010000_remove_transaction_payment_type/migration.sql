-- Retrait du type de campagne TRANSACTION_PAYMENT (Type 2) : seul
-- TRANSACTION_SETTLEMENT (Type 1, Transaction ↔ Règlement) est conservé.
-- PostgreSQL ne sait pas retirer une valeur d'un enum : on recrée le type
-- et on bascule la colonne (même pattern que la migration
-- remove_validation_campaign_types du 2026-09-17).
-- Prérequis : aucune campagne ne porte le type retiré (vérifié et purgé
-- avant cette migration — 6 campagnes supprimées à la demande de l'utilisateur).
ALTER TYPE "CampaignType" RENAME TO "CampaignType_old";

CREATE TYPE "CampaignType" AS ENUM ('TRANSACTION_SETTLEMENT');

ALTER TABLE "Campaign"
  ALTER COLUMN "type" TYPE "CampaignType"
  USING ("type"::text::"CampaignType");

DROP TYPE "CampaignType_old";
