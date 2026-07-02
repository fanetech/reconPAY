-- Multi-structures : chaque structure (organisation) est cloisonnée.
-- Les données existantes sont rattachées à une « Structure Démo ».

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- Backfill : structure par défaut pour les données existantes.
INSERT INTO "Organization" ("id", "name")
VALUES ('00000000-0000-0000-0000-000000000001', 'Structure Démo');

-- User.organizationId
ALTER TABLE "User" ADD COLUMN "organizationId" TEXT;
UPDATE "User" SET "organizationId" = '00000000-0000-0000-0000-000000000001';
ALTER TABLE "User" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "User_organizationId_idx" ON "User"("organizationId");

-- Campaign.organizationId
ALTER TABLE "Campaign" ADD COLUMN "organizationId" TEXT;
UPDATE "Campaign" SET "organizationId" = '00000000-0000-0000-0000-000000000001';
ALTER TABLE "Campaign" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Campaign_organizationId_idx" ON "Campaign"("organizationId");

-- RuleConfig : unicité par (structure, clé) au lieu de clé globale.
ALTER TABLE "RuleConfig" ADD COLUMN "organizationId" TEXT;
UPDATE "RuleConfig" SET "organizationId" = '00000000-0000-0000-0000-000000000001';
ALTER TABLE "RuleConfig" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "RuleConfig" ADD CONSTRAINT "RuleConfig_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
DROP INDEX "RuleConfig_key_key";
CREATE UNIQUE INDEX "RuleConfig_organizationId_key_key" ON "RuleConfig"("organizationId", "key");

-- AuditLog.organizationId (nullable : actions système)
ALTER TABLE "AuditLog" ADD COLUMN "organizationId" TEXT;
UPDATE "AuditLog" SET "organizationId" = '00000000-0000-0000-0000-000000000001';
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "AuditLog_organizationId_idx" ON "AuditLog"("organizationId");
