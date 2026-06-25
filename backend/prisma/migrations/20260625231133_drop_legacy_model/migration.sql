-- Refonte campagnes (Lot 4) : suppression du modèle legacy (Transaction,
-- SettlementRecord, ReconciliationSession, Discrepancy) remplacé par le canevas
-- LedgerEntry et les entités campagne.
DROP TABLE IF EXISTS "Discrepancy" CASCADE;
DROP TABLE IF EXISTS "ReconciliationSession" CASCADE;
DROP TABLE IF EXISTS "SettlementRecord" CASCADE;
DROP TABLE IF EXISTS "Transaction" CASCADE;
DROP TYPE IF EXISTS "ReconciliationStatus";
