-- Le taux d'échec se mesure par moyen de paiement (Orange, Moov, Wave…) et non par canal.
ALTER TYPE "AlertScope" ADD VALUE IF NOT EXISTS 'PAYMENT_METHOD';

-- Les règles déjà enregistrées gardent leur seuil et leur criticité : seule la métrique change.
UPDATE "RuleConfig"
SET "value" = (
  SELECT COALESCE(jsonb_agg(
    CASE WHEN e->>'metric' = 'failureRateByCategory'
         THEN jsonb_set(e, '{metric}', '"failureRateByPaymentMethod"')
         ELSE e END), '[]'::jsonb)
  FROM jsonb_array_elements("value") e)
WHERE "key" = 'alerting.rules' AND jsonb_typeof("value") = 'array';

-- Les alertes ouvertes sur l'ancienne métrique sont recalculées à chaque évaluation : on les retire.
DELETE FROM "Alert" WHERE "status" = 'OPEN' AND "metric" = 'failureRateByCategory';
