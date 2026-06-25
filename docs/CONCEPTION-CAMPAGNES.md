# Conception — Réconciliation par campagnes (refonte)

> Document de conception validé avant implémentation.
> Choix retenus : **refonte** du modèle, **3 sources** (CSV/Excel, SQL, API),
> **4 types** de réconciliation, **IA** sur tous les axes.
> L'IA détecte/propose/score, l'humain décide (RG-10) — non négociable.

---

## 1. Concept central : la campagne

La **campagne de réconciliation** devient l'unité de travail. Tout s'y rattache :
configuration des sources, import en staging, normalisation, catégorisation,
exécution du rapprochement, traitement des écarts, validation et export.

```
Campagne (type, période, catégorie)
 ├── Sources (CSV/Excel | SQL | API)   ← d'où viennent les données
 ├── Imports → lignes en STAGING       ← normalisées vers le canevas, pas encore engagées
 │     └── aperçu + validation + mapping → COMMIT
 ├── Registre (LedgerEntry)            ← le canevas : lignes chargées définitivement
 ├── Run de rapprochement              ← le moteur (selon le type)
 ├── Écarts / appariements             ← résultats
 └── Validation + Export               ← clôture
```

---

## 2. Le canevas (format pivot) : `LedgerEntry`

Toute source, quel que soit son format, est normalisée vers cette entité unique.
C'est ce qui rend le moteur générique.

| Champ | Type | Rôle |
|---|---|---|
| `id` | uuid | |
| `campaignId` | fk | campagne propriétaire |
| `sourceId` | fk | source d'origine |
| `side` | enum `LEFT`/`RIGHT` | côté du rapprochement |
| `externalRef` | string | référence métier |
| `matchingKey` | string | clé de rapprochement normalisée (calculée à l'import) |
| `amount` | BigInt | montant (FCFA, entier) |
| `currency` | string | devise |
| `valueDate` | DateTime | date de valeur |
| `category` | string? | catégorie (canal, type d'opération…) |
| `counterparty` | string? | partenaire / marchand / émetteur |
| `label` | string? | libellé |
| `status` | enum | `STAGED`→`LOADED`→`MATCHED`/`UNMATCHED`/`DISCREPANCY` |
| `rawData` | Json | ligne source brute (traçabilité intégrale) |
| `aiCategory` | string? | catégorie suggérée par l'IA |
| `aiRiskScore` | Float? | score de risque IA (validation/export) |

**Principe clé** : `side=LEFT` vs `side=RIGHT`. Le moteur rapproche toujours
LEFT contre RIGHT. Selon le type de campagne, on place :
- transactions à gauche, règlements à droite, OU
- transactions à gauche, paiements à droite, OU
- transactions internes à gauche, statut externe à droite, OU
- transactions à valider à gauche, rien à droite (validation simple).

---

## 3. Modèle de données (nouvelles entités)

```
Campaign            id, name, type, category?, status, periodStart?, periodEnd?,
                    rules(Json), createdBy, createdAt, stats(Json), ...
MatchRun            id, campaignId, mode(GLOBAL|BATCH|MANUAL), scope(Json),
                    rulesSnapshot(Json), matchedCount, discrepancyCount,
                    autoMatchRate, triggeredBy, startedAt, finishedAt
CampaignType (enum) TRANSACTION_SETTLEMENT | TRANSACTION_PAYMENT |
                    EXTERNAL_VALIDATION | VALIDATION_EXPORT
CampaignStatus      DRAFT | IMPORTING | READY | RUNNING | REVIEW | CLOSED
DataSource          id, campaignId, kind(CSV|EXCEL|SQL|API), side, config(Json),
                    columnMapping(Json), label
ImportBatch         id, sourceId, status(STAGED|COMMITTED|REJECTED), rowCount,
                    errorCount, report(Json), createdAt
LedgerEntry         (canevas, cf. §2)
MatchResult         id, campaignId, leftEntryId?, rightEntryId?, method(EXACT|
                    TOLERANCE|FUZZY_AI|MANUAL), score, status
Discrepancy         (réutilisé/adapté : rattaché à campaignId + leftEntry/rightEntry)
ExportRecord        id, campaignId, format, filePath?, generatedBy, createdAt
```

Entités conservées : `User`, `Partner`, `Channel`, `Merchant`, `RuleConfig`,
`AuditLog`, `Alert`. Entités refondues : `Transaction`/`SettlementRecord` →
absorbées par `LedgerEntry` (un type d'entrée = un `side` + une `category`).

---

## 3bis. Modes d'exécution d'une réconciliation

Au sein d'une campagne, le rapprochement peut être lancé selon 3 modes :

| Mode | Description | Lot |
|---|---|---|
| **Global** | Tout le registre de la campagne d'un coup. | 3 |
| **Batch / sélection** | Un sous-ensemble : par catégorie, période, ou sélection de lignes. | 3 |
| **Un à un (manuel)** | L'opérateur apparie manuellement une ligne LEFT ↔ une ligne RIGHT (idéal pour litiges et confirmation des suggestions floues de l'IA). | 6 |

Chaque exécution produit un `MatchRun` (horodaté, attribué, scope du mode) → traçabilité.

## 3ter. Règles de réconciliation (paramétrables, par campagne)

Les règles ne sont **plus globales** (l'actuel `RuleConfig`) mais **attachées à la
campagne**, stockées en JSON (`Campaign.rules`). Cycle de vie :

- **proposées par défaut selon le type** à la création de la campagne,
- **ajustables pendant l'import** des données,
- **modifiables à tout moment** avant chaque run,
- **lues par l'IA** pour cadrer ses suggestions, et **l'IA peut en suggérer**.

### Règles communes (tous types de rapprochement)
- **Clé de rapprochement** : champ(s) de référence + normalisation (retirer préfixe
  type `STL-`, casse, espaces, composite réf+montant).
- **Tolérance de montant** : exacte | ± fixe (FCFA) | ± pourcentage.
- **Frais structurels** : comparer brut vs net, barème connu non considéré comme écart (RG-02).
- **Fenêtre de date** : N jours, ouvrés ou calendaires.
- **Cardinalité** : 1↔1 | 1↔N (un règlement groupé) | N↔1.
- **Unicité** : une ligne réconciliée une seule fois (RG-05).

### Spécifiques par type

| Type | Règles additionnelles |
|---|---|
| `TRANSACTION_SETTLEMENT` | barème de frais par canal/partenaire ; détection doublon de règlement |
| `TRANSACTION_PAYMENT` | clé sur id paiement/autorisation ; tolérance de capture partielle |
| `EXTERNAL_VALIDATION` | table de correspondance des statuts (interne↔externe) ; règles de correction proposées |
| `VALIDATION_EXPORT` | critères de validation (seuil montant, absence d'anomalie, catégorie autorisée) ; seuil de score de risque IA → revue humaine obligatoire ; format d'export |

### Exploitation par l'IA
- **Lit** les règles pour borner ses suggestions (le matching flou reste dans les
  tolérances définies).
- **Suggère** des règles à l'ingestion (préfixe de référence récurrent, tolérance
  = frais récurrents détectés…).
- **Apprend** des résolutions passées → propose des règles de correction.

## 4. Les 4 types de réconciliation

| Type | LEFT | RIGHT | Moteur | Sortie |
|---|---|---|---|---|
| `TRANSACTION_SETTLEMENT` | transactions | règlements | cascade réf→montant→date | écarts typés |
| `TRANSACTION_PAYMENT` | transactions | paiements | même cascade | écarts typés |
| `EXTERNAL_VALIDATION` | transactions internes | statuts système externe | jointure par réf + comparaison statut | corrections proposées |
| `VALIDATION_EXPORT` | transactions à valider | — | scoring risque + règles | liste validée exportable |

Les 3 premiers partagent **le même moteur générique** (LEFT vs RIGHT). Le 4e est
un workflow validation→export, sans côté droit.

---

## 5. Les sources de données

Interface commune `SourceConnector.fetch() → lignes brutes[]` puis normalisation
via `columnMapping` vers `LedgerEntry` (staging).

- **CSV / Excel** : upload (csv-parse / exceljs déjà présents). Mapping de colonnes.
- **SQL** : connexion lecture seule à une base externe (host/port/db/credentials
  chiffrés en config), requête `SELECT` paramétrée. ⚠️ lecture seule stricte.
- **API** : générique — URL, méthode, en-têtes/clé, chemin JSON vers le tableau
  de lignes, pagination simple. Pas de connecteur propriétaire.

**Sécurité** : les credentials SQL/API sont stockés chiffrés (jamais en clair),
l'accès SQL est restreint au `SELECT`.

---

## 6. Apport de l'IA (service FastAPI étendu)

| Fonction IA | Endpoint | Principe |
|---|---|---|
| **Mapping de colonnes** | `/ai/suggest-mapping` | reçoit les en-têtes + échantillon → propose colonne→champ canevas (montant/date/réf) avec confiance |
| **Matching flou** | `/ai/fuzzy-match` | sur les LEFT non appariés, propose le RIGHT le plus probable (similarité réf + proximité montant/date) + score |
| **Suggestion de correction** | `/ai/suggest-correction` | d'après l'historique des résolutions, propose la correction d'un écart récurrent |
| **Score de risque** | `/detect/merchant` (réutilisé) + `/ai/risk` | priorise les transactions à revoir avant export |
| **Catégorisation auto** | `/ai/categorize` | clustering/règles → `aiCategory` sur les lignes chargées |

Tout est **suggestion scorée** ; l'humain valide. Aucune écriture en base depuis
l'IA (RG-10).

---

## 7. Écrans (front)

- **Liste des campagnes** : créer, filtrer par type/statut/catégorie.
- **Détail campagne** (onglets) :
  1. **Sources** — configurer CSV/Excel/SQL/API par côté (LEFT/RIGHT).
  2. **Import (staging)** — lancer l'import, voir l'aperçu des lignes normalisées,
     le mapping (avec suggestions IA), le rapport de validation → **Valider le chargement**.
  3. **Rapprochement** — lancer le run, voir le taux, les appariements (dont les
     suggestions IA à confirmer), les écarts par catégorie.
  4. **Écarts** — workflow de traitement (réutilise J3) + suggestions de correction.
  5. **Validation & export** — valider la liste, exporter (CSV/Excel/PDF).

---

## 8. Plan d'implémentation par lots (livrables testables)

> Chaque lot compile, tourne en conteneur, est testé, puis committé.
> On n'enchaîne au lot suivant qu'une fois le précédent validé.

### Lot 1 — Schéma & socle campagne (sans IA, sans sources avancées)
- Nouveau schéma Prisma (Campaign+rules, DataSource, ImportBatch, LedgerEntry,
  MatchRun, MatchResult ; refonte Discrepancy ; migration).
- Module `campaign` : CRUD campagnes ; **règles par défaut selon le type** à la
  création ; endpoint d'édition des règles (modifiables à tout moment).
- Front : liste + création (choix du type → règles par défaut proposées) + détail
  (squelette d'onglets) + onglet **Règles** éditable.
- **Critère** : créer une campagne `TRANSACTION_SETTLEMENT`, voir/éditer ses règles.

### Lot 2 — Import CSV/Excel → staging → canevas → commit
- Connecteur CSV/Excel + mapping de colonnes + staging (ImportBatch).
- Aperçu des lignes normalisées + rapport de validation + commit vers LedgerEntry.
- Front : onglet Sources + onglet Import (aperçu, mapping manuel, valider).
- **Critère** : importer 2 fichiers (LEFT+RIGHT) en staging, valider, voir les
  LedgerEntry chargés dans la campagne.

### Lot 3 — Moteur de rapprochement générique (LEFT vs RIGHT) + modes global/batch
- Moteur déterministe sur LedgerEntry piloté par les **règles de la campagne**
  (cascade RG-01→05, tolérances/fenêtre/cardinalité lues des règles).
- Modes **global** et **batch/sélection** (par catégorie, période, sélection) →
  `MatchRun` horodaté avec snapshot des règles.
- MatchResult + écarts typés rattachés à la campagne, filtrables par catégorie.
- Front : onglet Rapprochement (choix du mode, taux, appariements, écarts) +
  traitement (réutilise J3).
- **Critère** : run global ET run par catégorie → taux + écarts, qualité ≥ J2.

### Lot 4 — Les 4 types + catégorisation
- Types TRANSACTION_PAYMENT, EXTERNAL_VALIDATION, VALIDATION_EXPORT.
- Catégorisation des lignes + réconciliation filtrée par catégorie.
- Validation + export (CSV/Excel/PDF) pour VALIDATION_EXPORT.
- **Critère** : une campagne de chaque type produit un résultat démontrable.

### Lot 5 — Sources SQL & API
- Connecteur SQL (lecture seule, credentials chiffrés) + connecteur API générique.
- Front : configuration de ces sources.
- **Critère** : importer depuis une requête SQL et depuis une API de test.

### Lot 6 — Rapprochement manuel (un à un) + IA enrichie
- **Mode un-à-un** : apparier/délier manuellement une ligne LEFT ↔ RIGHT
  (MatchRun mode MANUAL), idéal pour litiges et confirmation des suggestions IA.
- /ai/suggest-mapping, /ai/fuzzy-match (borné par les règles), /ai/suggest-correction,
  /ai/categorize, score de risque. Suggestions stockées, jamais d'action auto (RG-10).
- L'IA **lit les règles de la campagne** et peut **suggérer des règles** à l'import.
- Front : suggestions IA (mapping, appariements flous à confirmer un-à-un,
  corrections, risque) avec validation humaine.
- **Critère** : import avec mapping suggéré ; non-matchés avec propositions IA
  scorées confirmables un-à-un ; transactions triées par risque avant export ;
  au moins une règle suggérée par l'IA.

---

## 9. Risques & arbitrages

- **Ampleur** : ~6 lots, comparable à plusieurs jalons. Livraison incrémentale
  impérative.
- **Refonte** : casse J1/J2 actuels. On garde l'historique git (commits J0–J5)
  comme point de retour ; la refonte se fait sur une nouvelle base de code.
- **SQL/API** : surface de sécurité (credentials, lecture seule) — traiter avec soin.
- **IA** : commencer par des heuristiques robustes (similarité, règles) avant des
  modèles lourds ; rester interprétable (cohérent avec le cahier).
```
