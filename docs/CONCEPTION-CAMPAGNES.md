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
- **lues par le moteur de rapprochement et de suggestions** à chaque exécution.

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
| `VALIDATION_EXPORT` | critères de validation (seuil montant, absence d'alerte, catégorie autorisée) ; seuil de score de risque → revue humaine obligatoire ; format d'export |

### Exploitation par les suggestions
- Le moteur de suggestions par similarité **lit** les règles pour borner ses
  propositions (les appariements suggérés restent dans les tolérances définies).
- La stratégie de rapprochement est **exclusive** (`strategy`: NORMALIZATION ou
  MANUAL) et les suggestions (`assist`) s'appliquent au **résidu** de la
  stratégie active.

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

## 6. Assistance intégrée (suggestions déterministes)

> Depuis le recentrage du 2026-07-02, l'assistance est **intégrée au backend
> NestJS** (plus de service Python) et entièrement déterministe.

| Fonction | Endpoint | Principe |
|---|---|---|
| **Mapping de colonnes** | heuristique à l'import | devine colonne→champ canevas d'après les en-têtes (réf/montant/date…) |
| **Suggestions d'appariement** | `GET /campaigns/:id/match/suggestions` | sur les lignes non appariées, similarité de Levenshtein sur les références (70 %) + proximité de montant (30 %), affectation un-à-un par score décroissant, seuil 0,6, **explication en français** |

Tout est **suggestion scorée et expliquée** ; l'humain confirme chaque paire
(`POST /match/manual`). Aucune action automatique (RG-10).

---

## 7. Écrans (front)

- **Liste des campagnes** : créer, filtrer par type/statut/catégorie.
- **Détail campagne** (onglets) :
  1. **Sources** — configurer CSV/Excel/SQL/API par côté (LEFT/RIGHT).
  2. **Import (staging)** — lancer l'import, voir l'aperçu des lignes normalisées,
     le mapping (deviné), le rapport de validation → **Valider le chargement**.
  3. **Rapprochement** — lancer le run, voir le taux, les écarts détaillés
     (export CSV/Excel), l'appariement manuel et les suggestions par similarité
     à confirmer.
  4. **Pilotage** — indicateurs (KPI) de la campagne.
  5. **Alertes** — alertes par seuils, qualification, escalade.
  6. **Validation & export** — valider la liste, exporter (CSV/Excel).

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

### Lot 6 — Rapprochement manuel (un à un) + suggestions
- **Mode un-à-un** : apparier/délier manuellement une ligne LEFT ↔ RIGHT
  (MatchRun mode MANUAL), idéal pour litiges et confirmation des suggestions.
- Suggestions d'appariement **par similarité** (bornées par les règles de la
  campagne), mapping de colonnes deviné à l'import. Jamais d'action auto (RG-10).
- Front : suggestions scorées et expliquées, à confirmer un-à-un.
- **Critère** : import avec mapping deviné ; non-matchés avec propositions
  scorées confirmables un-à-un.

> _Note (2026-07-02)_ : la version initiale de ce lot déléguait ces fonctions à
> un service IA Python ; elles sont désormais intégrées au backend NestJS en
> heuristiques déterministes (cf. §6), l'IA étant reléguée en perspective (§10.4).

---

## 9. Risques & arbitrages

- **Ampleur** : ~6 lots, comparable à plusieurs jalons. Livraison incrémentale
  impérative.
- **Refonte** : casse J1/J2 actuels. On garde l'historique git (commits J0–J5)
  comme point de retour ; la refonte se fait sur une nouvelle base de code.
- **SQL/API** : surface de sécurité (credentials, lecture seule) — traiter avec soin.
- **Assistance** : heuristiques robustes et interprétables (similarité, règles,
  seuils) ; les modèles d'apprentissage restent une perspective (§10.4).

---

## 10. Indicateurs de pilotage & alertes par seuils (référence)

> **Recentrage du 2026-07-02** : la détection d'anomalies par apprentissage
> automatique (service Python/FastAPI, z-score robuste, Isolation Forest,
> réentraînement) a été **retirée** au profit d'un moteur déterministe et
> explicable. L'IA est désormais une **perspective d'évolution** (cf. §10.4).

Principe non négociable **RG-10** : le système **détecte et alerte**, l'humain
**qualifie et décide** ; aucune action corrective automatique.

### 10.1. Moteur d'indicateurs (module `indicators`)

KPI calculés **par campagne** par agrégation SQL directe du registre
(`LedgerEntry`, `MatchResult`, `CampaignDiscrepancy`) :

| Indicateur | Définition |
|---|---|
| `autoMatchRate` | rapprochées / (rapprochées + en écart) |
| `volumeByCategory` | volume + montant par canal/catégorie |
| `failureRateByCategory` | part de lignes en écart par canal |
| `avgLatencyDays` | délai moyen gauche↔droite des paires rapprochées |
| `openDiscrepancies` | écarts ouverts (OPEN/IN_PROGRESS/ESCALATED) |
| `avgResolutionHours` | délai moyen de traitement des écarts clos |

- Cache **Redis** (TTL 60 s, ENF-03), recalcul planifié (cron 5 min) + endpoint
  `POST /campaigns/:id/indicators/refresh`.
- Lecture : `GET /campaigns/:id/indicators` ; affichage dans l'onglet **Pilotage**.

### 10.2. Moteur d'alertes par règles/seuils (module `alerting`)

Les règles vivent dans **RuleConfig** (clé `alerting.rules`), paramétrables sans
modification du code (ENF-15) via l'écran **Admin** (réservé ADMIN) :

```json
[
  { "metric": "autoMatchRate", "operator": "LT", "threshold": 0.8, "severity": "WARNING" },
  { "metric": "failureRateByCategory", "operator": "GT", "threshold": 0.2, "severity": "CRITICAL" },
  { "metric": "openDiscrepancies", "operator": "GT", "threshold": 10, "severity": "WARNING", "windowMinutes": 30 }
]
```

L'évaluateur (cron 10 min + `POST /campaigns/:id/alerts/run`) :
1. recalcule les indicateurs de la campagne ;
2. applique chaque règle (métriques campagne → scope `CAMPAIGN` ; taux d'échec
   par canal → une alerte par canal, scope `CHANNEL`) ;
3. applique la **fenêtre de persistance** (`windowMinutes`) : la condition doit
   rester vraie pendant la fenêtre (première observation mémorisée dans Redis)
   avant de déclencher ;
4. ne garde que l'alerte **la plus critique** par (portée, cible, métrique) ;
5. matérialise des `Alert` **explicables** : contexte = valeur observée,
   opérateur, seuil, explication en français
   (ex. « Taux d'échec du canal ECOMMERCE à 60 % (> seuil 20 %) »).

Idempotence : les alertes **OUVERTES** sont recalculées à chaque évaluation ;
les alertes **qualifiées** (confirmée, surveillance, escaladée) sont conservées
et ne sont pas dupliquées.

### 10.3. Qualification humaine d'une alerte (CU-11)

Inchangée : `OPEN → CONFIRMED / FALSE_POSITIVE / WATCHING`, puis escalade vers
un superviseur (note d'investigation) et résolution (superviseur). Chaque action
est auditée. La qualification **guide l'ajustement des seuils** (RG-12) : des
faux positifs récurrents sur une règle indiquent un seuil à relever.

### 10.4. Perspectives (hors périmètre v1)

- **Détection ML** en complément des seuils : séries temporelles par canal,
  détection non supervisée des profils marchands atypiques.
- **Seuils adaptatifs** calibrés sur l'historique des indicateurs et des
  qualifications.
- **Suggestions apprenantes** : améliorer le score de similarité à partir des
  appariements manuels confirmés.

Toute évolution restera soumise à RG-10 : le système propose, l'humain décide.

### 10.5. Flux de bout en bout (récapitulatif)

```
LedgerEntry (canevas)
  → moteur d'indicateurs (agrégations SQL, cache Redis)
  → évaluateur de règles/seuils (RuleConfig alerting.rules)
  → Alert (criticité, contexte explicable)
  → console Alertes : qualification humaine (CU-11)
  → escalade / résolution (superviseur), piste d'audit
```
