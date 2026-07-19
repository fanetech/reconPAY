-- Planification de l'auto-import pour les sources SQL/API.
ALTER TABLE "DataSource" ADD COLUMN "schedule" JSONB;
ALTER TABLE "DataSource" ADD COLUMN "lastSyncAt" TIMESTAMP(3);
