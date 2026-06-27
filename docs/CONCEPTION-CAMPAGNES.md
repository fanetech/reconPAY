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

---

## 10. Détection d'anomalies — les deux services IA (référence)

La plateforme embarque **deux détecteurs distincts**, exposés par le service
Python/FastAPI (`ai-service`). Le backend les appelle (module `anomaly`),
stocke les `Alert` produites et les présente dans la page **Alertes**. Principe
non négociable **RG-10** : l'IA **détecte et propose**, l'humain **qualifie et
décide** ; aucune action corrective automatique ; le service IA n'écrit jamais
en base.

### 10.1. Détecteur « canal » — série temporelle (z-score robuste)

**But** : repérer une **anomalie de volume** dans le temps pour une catégorie de
canal (chute = incident/panne ; pic = fraude/bug). Fichier :
`ai-service/app/models/channel_detector.py`.

**Méthode (statistique, sans entraînement) :**
1. Le backend agrège le **volume de transactions par heure** d'une catégorie
   (SQL `date_trunc('hour', valueDate)` sur `LedgerEntry`) → une **série**.
2. Le service calcule la **« normale »** sur l'historique (tous les points sauf
   le dernier) :
   - **médiane** = valeur typique (robuste aux extrêmes, contrairement à la moyenne) ;
   - **MAD** (Median Absolute Deviation) = dispersion typique autour de la médiane ;
   - **écart estimé** = `MAD × 1.4826` (constante reliant MAD à l'écart-type d'une loi normale).
3. **Bande de normalité** = `médiane ± 3 × écart`.
4. Le **dernier point** hors bande → **anomalie**.
5. **z-score robuste** = `(observé − médiane) / écart` → score + criticité :
   `|z| ≥ 3` → WARNING, `|z| ≥ 4` → CRITICAL.

> Exemple réel : « volume observé=6, attendu≈1, z=5.0 » → 6 transactions dans une
> heure alors que la normale est ~1 → hausse à 5 écarts → **CRITICAL**.

**Pourquoi pas Prophet ?** Le cahier privilégie « simple + interprétable >
complexe ». Cette méthode est légère (aucun entraînement, aucune dépendance
lourde), **explicable** (chaque alerte se justifie en une phrase : valeur
observée vs bande), et suffisante pour des chutes/pics de volume. Choix assumé,
à présenter comme tel dans le mémoire.

### 10.2. Détecteur « marchand / contrepartie » — Isolation Forest (ML)

**But** : repérer un **profil de comportement atypique** (montants anormaux,
activité nocturne suspecte…). Fichier :
`ai-service/app/models/merchant_detector.py`. Algorithme : **Isolation Forest**
(scikit-learn), non supervisé.

**Features (4 dimensions par contrepartie) :**
`volume` (nb de transactions), `avg_amount` (montant moyen),
`distinct_customers`, `night_ratio` (part d'activité nocturne, heures < 6h).

**Cycle de vie du modèle :**
1. **Entraînement au démarrage** du service (FastAPI `lifespan`) sur ~2000
   profils de marchands « normaux » générés de façon déterministe.
2. Le modèle est **sérialisé** dans `ai-service/artifacts/merchant_iforest.joblib`.
3. S'il existe au démarrage, il est **rechargé** au lieu d'être ré-entraîné.
4. À chaque détection : le backend calcule les 4 features réelles
   (SQL d'agrégation sur `LedgerEntry`) et le service renvoie
   `is_anomaly` + `score` (plus bas = plus atypique).

**Principe de l'Isolation Forest :** il construit des arbres qui « isolent » les
points par coupes aléatoires. Un point atypique est isolé en **peu de coupes**
(il est « loin » des autres) → score d'anomalie élevé. Avantage : pas besoin de
données labellisées (non supervisé), rapide.

### 10.3. Comparaison

| | Canal (série temporelle) | Marchand (Isolation Forest) |
|---|---|---|
| Nature | Statistique (médiane/MAD) | Machine learning (scikit-learn) |
| Entraînement | Aucun (calcul à la volée) | Oui, au démarrage, sérialisé `.joblib` |
| Détecte | Pic/chute de volume dans le temps | Profil multi-critères atypique |
| Interprétabilité | Très forte (z-score, bande) | Moyenne (score d'isolement) |
| Entrée | Série horaire d'une catégorie | 4 features d'une contrepartie |

### 10.4. Qualification humaine d'une alerte (CU-11)

Chaque alerte porte 3 actions, qui changent son `status` (tracé dans l'audit) :

| Action | Statut | Sens |
|---|---|---|
| **Confirmer** | `CONFIRMED` | vraie anomalie |
| **Faux positif** | `FALSE_POSITIVE` | l'IA s'est trompée |
| **Surveiller** | `WATCHING` | à garder à l'œil |

### 10.5. Boucle d'apprentissage (RG-12) — état & cible

**RG-12** : « la qualification d'une alerte alimente le réentraînement. »

**État initial (lots IA précédents) :** les qualifications étaient seulement
**stockées** (statut + audit), mais **non réinjectées** dans les modèles — la
détection suivante ne tenait pas compte des « faux positifs » passés. La boucle
était *conçue* (données persistées) mais *non branchée*.

**Cible implémentée (réentraînement) :** la qualification influence désormais
les détections futures, en restant interprétable et conforme à RG-10 (le
réentraînement est déclenché par l'humain, pas une action corrective automatique
sur les transactions) :

1. **Mémoire de feedback** : à la qualification, on conserve les **features de
   l'alerte** (le `context` de l'`Alert` contient déjà la série / les features).
   - `FALSE_POSITIVE` → exemple « **à ne plus signaler** » (profil en réalité normal).
   - `CONFIRMED` → exemple « **anomalie avérée** » (profil réellement atypique).
2. **Réentraînement marchand (Isolation Forest)** : un endpoint/déclencheur
   `POST /ai/retrain/merchant` reçoit les features normales connues + les
   contre-exemples (faux positifs ré-injectés comme « normaux ») et **ré-entraîne**
   le modèle, puis le **re-sérialise** (`.joblib`) et le recharge à chaud.
3. **Ajustement canal (séries)** : le détecteur n'a pas de modèle entraîné ; le
   feedback agit via un **seuil par catégorie** mémorisé (si une catégorie génère
   des faux positifs répétés, on relève son seuil `k` → moins sensible).
4. **Déclenchement** : bouton **« Réentraîner le modèle »** dans la page Alertes
   (réservé analyste/superviseur), ou job planifié. Audité (RG-13).

> Garde-fou RG-10 : le réentraînement modifie **le modèle de détection**, jamais
> les transactions/règlements. Il ne corrige rien automatiquement ; il rend les
> **futures suggestions** plus pertinentes. L'humain reste dans la boucle.

### 10.6. Flux de bout en bout (récapitulatif)

```
LedgerEntry (canevas)
  → backend agrège (séries par catégorie / features par contrepartie)
  → appel service IA (/detect/channel, /detect/merchant)
  → Alert stockées (criticité, contexte) — RG-11
  → page Alertes : l'humain qualifie (CONFIRMED / FALSE_POSITIVE / WATCHING) — CU-11
  → feedback mémorisé → réentraînement (/ai/retrain/merchant) — RG-12
  → modèle rechargé → détections futures plus pertinentes
```
