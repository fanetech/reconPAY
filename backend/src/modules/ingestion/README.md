# Module Ingestion (F1 — Jalon J1)

Ingestion des flux de transactions internes et de règlements partenaires depuis
des fichiers CSV hétérogènes, vers un modèle normalisé en base.

## Endpoints

| Méthode | Route | Description |
|---|---|---|
| `POST` | `/api/ingestion/transactions` | Upload CSV de transactions internes |
| `POST` | `/api/ingestion/settlements` | Upload CSV de règlements partenaires |

**Corps** : `multipart/form-data`
- `file` : le fichier CSV
- `format` : `bank` ou `mobile_money` (sélectionne le connecteur)

**Réponse** (`IngestionReport`) :
```json
{
  "fileName": "transactions_bank.csv",
  "format": "bank",
  "totalRows": 393,
  "inserted": 393,
  "skippedDuplicates": 0,
  "invalidRows": 0,
  "errors": []
}
```

## Pipeline

1. **Parsing CSV** (`parsing/csv.util.ts`) — détection auto du séparateur
   (`,` `;` tab), tolérance BOM, en-têtes normalisées (trim + minuscules).
   Parsing robuste des **montants** (espaces, séparateurs de milliers, FCFA →
   `BigInt` entier) et des **dates multi-formats** (ISO, `DD/MM/YYYY`, epoch…).
2. **Normalisation** (`connectors/`) — un connecteur par format traduit les
   lignes vers `NormalizedTransaction` / `NormalizedSettlement`. Alias d'en-têtes
   FR/EN. Les lignes invalides sont collectées (n° de ligne + raison) sans
   interrompre l'ingestion.
3. **Résolution des références** — canaux et partenaires par code ; marchands
   créés à la volée si inconnus.
4. **Persistance idempotente** (ENF-08) — clé naturelle :
   - transactions : `(externalRef, channelId)`
   - règlements : `(partnerRef, partnerId)`
   Un enregistrement déjà présent est compté dans `skippedDuplicates`, pas réinséré.

## Connecteurs

| Format | Transactions | Règlements |
|---|---|---|
| `bank` | `BankTransactionConnector` (CSV `,`) | `BankSettlementConnector` |
| `mobile_money` | `MobileMoneyTransactionConnector` (CSV `;`) | `MobileMoneySettlementConnector` |

Ajouter un format = implémenter `Connector<T>` et l'enregistrer dans
`ConnectorRegistry`.

## Données de test

```bash
npm run generate:data -- 30 300   # 30 jours, ~300 tx/j, ~5% d'écarts
# → backend/prisma/sample-data/{transactions,settlements}_{bank,mobile_money}.csv
```
