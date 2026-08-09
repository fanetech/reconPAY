-- Portail d'accès (mobile, web, USSD...) — distinct du moyen de paiement
-- déjà porté par "category" (Orange, Moov, Telecel, Sank, Coris...).
ALTER TABLE "LedgerEntry" ADD COLUMN "portal" TEXT;
