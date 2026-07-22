-- Canal couvert par un versement, choisi par l'utilisateur à la saisie
-- (ventilation des versements par canal, en plus du suivi par partenaire).
ALTER TABLE "PartnerSettlementReceipt" ADD COLUMN "category" TEXT;
