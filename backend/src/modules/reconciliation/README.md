# Module Réconciliation (F2 — Jalon J2)

Moteur de rapprochement déterministe entre transactions internes et règlements
partenaires (RG-01 à RG-05), création des sessions et des écarts typés.

## Endpoints

| Méthode | Route | Description |
|---|---|---|
| `POST` | `/api/reconciliation/run` | Lance une réconciliation (enregistrements PENDING) |
| `GET` | `/api/reconciliation/sessions` | Historique des sessions |
| `GET` | `/api/reconciliation/sessions/:id` | Détail d'une session |
| `GET` | `/api/reconciliation/transactions` | Tableau filtrable (canal, partenaire, marchand, statut, période, pagination) |
| `GET` | `/api/reconciliation/discrepancies` | Liste des écarts avec type suggéré |
| `GET` | `/api/reconciliation/stats` | Compteurs (pending/matched/discrepancy) |
| `GET` | `/api/reconciliation/reference-data` | Canaux/partenaires/marchands (filtres front) |

## Algorithme (`matching.engine.ts`)

Seuils lus depuis `RuleConfig` (ENF-15, jamais en dur) via `RuleConfigService` :
`matching.amountToleranceFcfa`, `matching.dateWindowBusinessDays`.

Clé de rapprochement : un règlement référence sa transaction par
`partnerRef = STL-<externalRef>`. Cascade par transaction PENDING :

1. **Référence exacte** (RG-01) — index des règlements par externalRef candidat.
2. **Tolérance montant** (RG-02) — écart de montant brut ≤ tolérance ; les frais
   structurels déclarés (`fees`) ne sont pas une anomalie.
3. **Fenêtre de date** (RG-03) — en jours ouvrés (`business-days.util.ts`).

Sinon → **écart** (RG-04) avec `suggestedType` :
- `MISSING_PARTNER` : transaction sans règlement,
- `MISSING_INTERNAL` : règlement sans transaction,
- `TIMING` : montant ok mais hors fenêtre,
- `FEES` : écart de montant,
- `DUPLICATE` : règlements multiples pour une même transaction.

**Unicité** (RG-05) : un règlement déjà apparié n'est jamais réutilisé
(`usedSettlementIds`). Persistance transactionnelle (`$transaction`).

La `ReconciliationSession` consigne `totalProcessed`, `matchedCount`,
`discrepancyCount`, `autoMatchRate`.
