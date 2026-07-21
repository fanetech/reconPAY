-- Alertes de niveau source/partenaire (retard de versement, cf. PartnerSettlementReceipt).
ALTER TYPE "AlertScope" ADD VALUE IF NOT EXISTS 'SOURCE';
