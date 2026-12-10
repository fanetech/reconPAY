-- LedgerEntry.portal ("plateforme de paiement") devient paymentMethod
-- ("moyen de paiement" : Orange, Moov, Telecel, Sank, Coris...). `category`
-- reste le canal (support : mobile, web, TPE, guichet, USSD...).
-- Simple renommage de colonne : les données existantes sont conservées.
ALTER TABLE "LedgerEntry" RENAME COLUMN "portal" TO "paymentMethod";
