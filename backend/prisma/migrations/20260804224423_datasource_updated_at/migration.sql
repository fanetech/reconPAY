-- Date de dernière modification d'une source (mise à jour automatique par
-- Prisma à chaque UPDATE) — affichée à côté de la date de création dans l'UI.
ALTER TABLE "DataSource" ADD COLUMN "updatedAt" TIMESTAMP(3);
UPDATE "DataSource" SET "updatedAt" = "createdAt" WHERE "updatedAt" IS NULL;
ALTER TABLE "DataSource" ALTER COLUMN "updatedAt" SET NOT NULL;
