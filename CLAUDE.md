# CLAUDE.md — Contexte du projet

> Fichier de contexte pour Claude Code. À lire **en entier** avant toute génération de code.
> Ce document décrit le projet, l'architecture, les conventions et le découpage en jalons.
> Mettre à jour ce fichier au fur et à mesure de l'avancement.

---

## 1. Vue d'ensemble du projet

### 1.1. Objectif

> Thème : **« Conception et mise en œuvre d'une plateforme intelligente de réconciliation automatique des transactions de paiement »**

Construire une **plateforme de réconciliation automatique des transactions de paiement multi-canaux**, augmentée d'un **moteur d'indicateurs de pilotage et d'alertes fondées sur des règles et des seuils paramétrables** — un système déterministe et explicable.

Le système ingère des transactions provenant de plusieurs canaux (TPE, mobile money, e-commerce, virements), les rapproche automatiquement avec les fichiers de règlement des partenaires, identifie les écarts, calcule des indicateurs de pilotage en continu et alerte de manière proactive quand un seuil est franchi (taux d'échec d'un canal, chute du taux de rapprochement, écarts en souffrance).

### 1.2. Contexte métier

- **Domaine** : fintech / paiement électronique dans l'espace UEMOA (Afrique de l'Ouest).
- **Volume cible** : > 20 000 transactions/jour, dimensionné pour 50 000/jour.
- **Utilisateurs** : équipe back-office (analystes, superviseurs) + administrateurs.
- **Devise principale** : FCFA (XOF), sans décimales par convention métier (montants entiers).

### 1.3. Principe fondamental

> **Le système détecte et propose, l'humain décide et valide.**
> Le moteur d'alertes ne déclenche **JAMAIS** d'action corrective automatique sur les transactions ou les règlements. Il se limite à alerter et à suggérer. Tout ajustement financier passe par une validation humaine. Ce principe est non négociable (exigence réglementaire + sécurité).

---

## 2. Stack technique

| Couche | Technologie | Notes |
|---|---|---|
| Front-end | **Next.js 14** (App Router) + TypeScript | Console web back-office uniquement |
| Back-end | **NestJS** + TypeScript | API REST, logique métier, indicateurs & alertes |
| ORM | **Prisma** | Schéma déclaratif, migrations |
| Base de données | **PostgreSQL 16** | Données transactionnelles |
| Cache / temps réel | **Redis 7** | Compteurs glissants, cache, agrégats |
| Conteneurisation | **Docker + docker-compose** | Déploiement on-premise |
| Auth | **JWT** (Passport) en cookies **HttpOnly** | RBAC 3 rôles |
| Graphiques | **Recharts** | Tableau de bord |
| Génération PDF | **pdfmake** ou **puppeteer** | Rapports |
| Génération Excel | **exceljs** | Rapports |

### Versions et contraintes
- Node.js : 20 LTS
- Tout en TypeScript strict côté back et front (`strict: true`).
- Pas de dépendance cloud propriétaire (souveraineté des données : déploiement on-premise).

---

## 3. Architecture (monorepo)

```
reconciliation-platform/
├── backend/                # API NestJS
│   ├── src/
│   │   ├── modules/
│   │   │   ├── campaign/         # campagnes : sources, import, rapprochement
│   │   │   ├── indicators/       # moteur d'indicateurs (KPI par campagne)
│   │   │   ├── alerting/         # alertes par règles/seuils + qualification
│   │   │   ├── dashboard/        # pilotage global & agrégats
│   │   │   ├── reports/          # rapports PDF/Excel
│   │   │   ├── admin/            # F6 — users, règles, connecteurs
│   │   │   ├── auth/             # authentification & RBAC
│   │   │   ├── health/           # santé backend + dépendances
│   │   │   └── audit/            # piste d'audit transverse
│   │   ├── common/              # guards, interceptors, decorators, filters
│   │   ├── config/              # configuration centralisée
│   │   └── main.ts
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   └── test/
├── frontend/               # Console Next.js
│   ├── app/
│   │   ├── (auth)/login/
│   │   ├── (dashboard)/
│   │   │   ├── reconciliation/
│   │   │   ├── discrepancies/
│   │   │   ├── alerts/
│   │   │   ├── reports/
│   │   │   └── admin/
│   │   └── layout.tsx
│   ├── components/
│   ├── lib/                     # client API, hooks, utils
│   └── types/                   # types partagés
├── shared/                 # types TypeScript partagés back/front
├── infra/
│   ├── docker-compose.yml
│   ├── init-db/
│   └── .env.example
└── CLAUDE.md               # ce fichier
```

### Communication inter-services
- Front (Next.js) → Back (NestJS) : REST/JSON, cookies HttpOnly (via routes proxy Next.js).
- Back ↔ PostgreSQL : via Prisma.
- Back ↔ Redis : cache des indicateurs et agrégats, fenêtres de persistance des alertes.

---

## 4. Conventions de code

### Général
- **Langue du code** : anglais (noms de variables, fonctions, commentaires techniques).
- **Langue de l'UI** : français (textes affichés aux utilisateurs).
- **Commits** : format Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
- Une branche par jalon : `jalon/J0-socle`, `jalon/J1-ingestion`, etc.

### Back-end (NestJS)
- Architecture modulaire : un module par domaine fonctionnel.
- DTOs validés avec `class-validator` + `class-transformer`.
- Toujours typer les retours. Pas de `any`.
- Logique métier dans les **services**, jamais dans les contrôleurs.
- Erreurs via les exceptions NestJS (`BadRequestException`, etc.) + filtre global.
- Variables d'environnement via `@nestjs/config`, jamais en dur.

### Front-end (Next.js)
- App Router, Server Components par défaut, Client Components quand nécessaire (`'use client'`).
- Pas de `localStorage`/`sessionStorage` pour les données sensibles (auth via cookies HttpOnly).
- Composants réutilisables dans `components/`, logique dans `lib/`.
- Tailwind CSS pour le style.
- Types partagés importés depuis `shared/`.

### Base de données (Prisma)
- Noms de tables en `PascalCase` (modèles Prisma), colonnes en `camelCase`.
- Toujours `createdAt` / `updatedAt` sur les entités principales.
- Index sur les colonnes de recherche/jointure fréquentes (référence transaction, dates, marchand).
- Montants stockés en entiers (FCFA sans décimales) — type `BigInt` ou `Int` selon volumétrie.

---

## 5. Modèle de données (entités principales)

À implémenter dans `backend/prisma/schema.prisma`. Entités clés :

- **User** : `id, email, passwordHash, fullName, role (ANALYST|SUPERVISOR|ADMIN), isActive, createdAt, updatedAt`
- **Partner** : `id, name, type (BANK|MOBILE_MONEY|SWITCH), code, isActive`
- **Channel** : `id, name, code (TPE|MOBILE_MONEY|ECOMMERCE|TRANSFER), isActive`
- **Merchant** : `id, externalId, name, mcc, channelIds, isActive, createdAt`
- **Transaction** (interne) : `id, externalRef, amount (BigInt, FCFA), currency, channelId, merchantId, partnerId, status, transactionDate, ingestedAt, reconciliationStatus (PENDING|MATCHED|DISCREPANCY), matchedSettlementId?`
- **SettlementRecord** (partenaire) : `id, partnerRef, amount (BigInt), netAmount (BigInt), fees (BigInt), partnerId, channelId, settlementDate, ingestedAt, reconciliationStatus, matchedTransactionId?`
- **ReconciliationSession** : `id, startedAt, finishedAt, totalProcessed, matchedCount, discrepancyCount, autoMatchRate (Float), triggeredBy`
- **Discrepancy** : `id, transactionId?, settlementId?, type (TIMING|FEES|MISSING_INTERNAL|MISSING_PARTNER|DUPLICATE|FORMAT|OTHER), status (OPEN|IN_PROGRESS|RESOLVED|TO_ADJUST|DISCARDED|ESCALATED), suggestedType?, amountGap (BigInt?), assignedTo?, resolvedBy?, validatedBy?, comment?, createdAt, updatedAt`
- **Alert** : `id, campaignId?, scope (CAMPAIGN|CHANNEL|MERCHANT), targetId, metric, severity (INFO|WARNING|CRITICAL), detectedAt, status (OPEN|CONFIRMED|FALSE_POSITIVE|WATCHING|ESCALATED|RESOLVED), qualifiedBy?, note?, context (Json : valeur observée, opérateur, seuil, explication)` — générée par le moteur de règles/seuils
- **RuleConfig** : `id, key, value (Json), description, updatedBy, updatedAt` — règles de matching & seuils d'alerte paramétrables (clé `alerting.rules`)
- **AuditLog** : `id, userId, action, entityType, entityId, details (Json), timestamp` — inaltérable, append-only

---

## 6. Règles de gestion (rappel — voir specs)

- **RG-01** : matching auto = contrepartie unique respectant référence + tolérances montant & date.
- **RG-02** : tolérance montant intègre les frais structurels connus (un écart = barème de frais connu n'est pas une anomalie).
- **RG-03** : fenêtre de date par défaut = 2 jours ouvrés, paramétrable par canal.
- **RG-04** : transaction non réconciliée après la fenêtre → écart automatique.
- **RG-05** : unicité du rapprochement (une transaction réconciliée une seule fois).
- **RG-06** : tout ajustement financier validé par un superviseur avant clôture.
- **RG-07** : un analyste ne valide pas ses propres ajustements (séparation des tâches).
- **RG-08** : toute action sur un écart est horodatée et attribuée (inaltérable).
- **RG-09** : écart non traité au-delà d'un délai configurable → escalade auto au superviseur.
- **RG-10** : la détection ne déclenche jamais d'action auto (humain dans la boucle).
- **RG-11** : chaque alerte a un niveau de criticité déterminant les notifications.
- **RG-12** : la qualification d'une alerte (faux positif…) guide l'ajustement des seuils.
- **RG-13** : tout accès/action sensible journalisé dans la piste d'audit.
- **RG-14** : moindre privilège (chaque rôle n'accède qu'au nécessaire).
- **RG-15** : données sensibles protégées, affichage restreint selon le rôle.

---

## 7. Matrice des permissions (RBAC)

| Fonction | ANALYST | SUPERVISOR | ADMIN |
|---|:---:|:---:|:---:|
| Consulter tableau de bord | ✅ | ✅ | ✅ |
| Consulter résultats réconciliation | ✅ | ✅ | ✅ |
| Qualifier/traiter un écart | ✅ | ✅ | ❌ |
| Valider un ajustement financier | ❌ | ✅ | ❌ |
| Escalader un écart | ✅ | ✅ | ❌ |
| Qualifier une alerte | ✅ | ✅ | ❌ |
| Déclencher action corrective | ✅ | ✅ | ❌ |
| Générer rapports standards | ✅ | ✅ | ✅ |
| Générer rapports réglementaires | ❌ | ✅ | ✅ |
| Consulter piste d'audit | ❌ | ✅ | ✅ |
| Gérer utilisateurs/rôles | ❌ | ❌ | ✅ |
| Paramétrer règles/seuils | ❌ | ❌ | ✅ |
| Configurer connecteurs | ❌ | ❌ | ✅ |

---

## 8. Exigences non fonctionnelles clés

- **ENF-01/02** : > 20 000 tx/jour, réconciliation quotidienne < 15 min.
- **ENF-03** : tableau de bord < 3 s, rafraîchissement ≤ 1 min.
- **ENF-04** : auth robuste, 2FA recommandé pour SUPERVISOR/ADMIN.
- **ENF-05** : TLS en transit, chiffrement des données sensibles au repos.
- **ENF-08** : ingestion & réconciliation **idempotentes** et reprenables.
- **ENF-10/11** : déployable on-premise, conteneurisé.
- **ENF-12** : UI en français.
- **ENF-15** : règles métier paramétrables sans modification du code.

---

## 9. Découpage en jalons

> Principe : **livraison par tranches verticales**. Chaque jalon traverse toutes les couches et produit un résultat démontrable. Construire un squelette de bout en bout, puis enrichir.
> En cas de retard : sacrifier la largeur (formats, rapports) avant la profondeur (chaîne complète).

### ▶ Jalon J0 — Socle technique
**But** : fondations propres, les 3 services démarrent et communiquent.

**Tâches**
1. Initialiser le monorepo avec la structure de dossiers (section 3).
2. Initialiser le projet NestJS dans `backend/`.
3. Initialiser le projet Next.js dans `frontend/`.
4. Créer `infra/docker-compose.yml` orchestrant : postgres, redis, backend, frontend.
5. Créer `infra/.env.example` avec toutes les variables.
6. Ajouter une route `/health` sur chaque service.
7. Back NestJS : endpoint agrégé qui vérifie ses dépendances (base, Redis).
8. Front Next.js : page qui appelle le back et affiche son statut.
9. README racine avec instructions de démarrage.

**Critère de réussite** : `docker-compose up` lance les 4 conteneurs ; le front affiche le statut "OK" remontant du back, qui vérifie ses dépendances.

**Définition de "terminé"** : commits sur `jalon/J0-socle`, README à jour, health-checks fonctionnels.

---

### ▶ Jalon J1 — Ingestion & modèle de données
**But** : des transactions et règlements entrent et sont stockés normalisés.

**Tâches**
1. Écrire le schéma Prisma complet (section 5). Générer la première migration.
2. Créer un seed avec données de référence (channels, partners, quelques merchants, users de test pour chaque rôle).
3. Module `ingestion` NestJS :
   - Endpoint `POST /ingestion/transactions` (upload CSV transactions internes).
   - Endpoint `POST /ingestion/settlements` (upload CSV règlements partenaires).
   - Parser CSV robuste (gestion séparateurs, dates multi-formats, montants).
   - Au moins 2 connecteurs de normalisation : un format "mobile money", un format "banque".
   - Idempotence : ne pas réingérer un enregistrement déjà présent (clé naturelle : partnerRef/externalRef).
4. Validation des données ingérées (champs obligatoires, formats) + rapport d'erreurs.
5. **Générateur de données synthétiques** (script) : produit des CSV réalistes (volumes, canaux, saisonnalités, ~5 % d'écarts injectés). Réutilisé en J4 et J5.

**Critère de réussite** : uploader un fichier transactions + un fichier règlements → données normalisées présentes en base, ré-upload sans doublon.

---

### ▶ Jalon J2 — Réconciliation déterministe & premiers écrans
**But** : voir le taux de matching et les écarts dans le front.

**Tâches**
1. Module `reconciliation` NestJS :
   - Service moteur de matching appliquant RG-01 à RG-05.
   - Lecture des règles depuis `RuleConfig` (paramétrable, pas en dur).
   - Algorithme : 1) référence exacte → 2) tolérance montant (frais connus) → 3) fenêtre date.
   - Classe chaque transaction : MATCHED ou DISCREPANCY (avec type suggéré).
   - Crée une `ReconciliationSession` avec stats (total, matched, discrepancy, autoMatchRate).
   - Endpoint `POST /reconciliation/run` et `GET /reconciliation/sessions/:id`.
2. Front Next.js :
   - Page "Réconciliation" : bouton lancer, affichage de la session, taux de matching.
   - Tableau filtrable (canal, partenaire, marchand, période) des transactions et statuts.
   - Liste des écarts avec leur type suggéré.

**Critère de réussite** : lancer une réconciliation sur données de test → taux de matching + liste d'écarts affichés dans le front.

---

### ▶ Jalon J3 — Workflow des écarts & sécurité RBAC
**But** : un analyste traite un écart, un superviseur valide, tout est tracé.

**Tâches**
1. Module `auth` :
   - Login/logout, JWT en cookies HttpOnly.
   - Hash des mots de passe (argon2 ou bcrypt).
   - Guards RBAC (decorator `@Roles(...)`) appliquant la matrice (section 7).
2. Module `discrepancy` :
   - Endpoints : lister (filtré par rôle), qualifier (CU-06), traiter/résoudre (CU-07), escalader (CU-08).
   - Workflow de statuts : OPEN → IN_PROGRESS → RESOLVED/TO_ADJUST/DISCARDED/ESCALATED.
   - RG-06/07 : ajustement financier → routage vers SUPERVISOR, interdiction de s'auto-valider.
   - RG-09 : job d'escalade auto après délai configurable.
3. Module `audit` :
   - Intercepteur global journalisant les actions sensibles dans `AuditLog` (append-only).
   - Endpoint de consultation (SUPERVISOR/ADMIN seulement).
4. Front :
   - Page login.
   - Écran traitement d'écart (qualification, commentaire, résolution).
   - Écran validation superviseur (file des ajustements à valider).
   - Affichage conditionnel selon le rôle.

**Critère de réussite** : analyste se connecte, traite un écart avec ajustement → superviseur valide → action visible dans l'audit. Un analyste ne peut pas valider son propre ajustement.

---

### ▶ Jalon J4 — Indicateurs de pilotage & alertes par seuils
**But** : un indicateur qui franchit un seuil déclenche une alerte visible et qualifiable.

**Tâches (NestJS)**
1. Module `indicators` — référentiel d'indicateurs par campagne :
   - Taux de réconciliation automatique, volumes par canal, taux d'échec par canal, latence moyenne gauche↔droite, écarts ouverts, délai moyen de traitement des écarts.
   - Calcul par agrégation SQL, cache Redis (TTL 60 s), recalcul planifié (cron) + à la demande.
   - Endpoint REST de lecture (`GET /campaigns/:id/indicators`).
2. Module `alerting` — moteur de règles/seuils :
   - Règles stockées dans `RuleConfig` (clé `alerting.rules`) : métrique, opérateur, seuil, criticité, fenêtre de persistance. Paramétrables **sans code** (ENF-15), édition réservée à l'ADMIN.
   - Évaluateur planifié (cron) : parcourt les indicateurs, déclenche une `Alert` quand une règle est satisfaite (ex. taux d'échec > 20 % → CRITICAL), avec contexte explicable (valeur observée, seuil, explication en français).
   - Idempotence : alertes OUVERTES recalculées, alertes qualifiées conservées.
   - Endpoint qualification d'alerte (CU-11) : CONFIRMED/FALSE_POSITIVE/WATCHING + escalade/résolution. **Aucune action corrective automatique** (RG-10).
3. Front :
   - Onglet "Pilotage" (KPI par campagne) et page "Alertes" triée par criticité.
   - Actions de qualification, escalade, résolution.

**Critère de réussite** : injecter des écarts → le taux d'échec du canal franchit le seuil → alerte CRITICAL générée et visible dans le front avec son explication.

**Note** : système déterministe et explicable — chaque alerte cite la valeur observée, l'opérateur et le seuil qui l'ont déclenchée.

---

### ▶ Jalon J5 — Tableau de bord, rapports & déploiement
**But** : démo complète de bout en bout.

**Tâches**
1. Module `dashboard` + front :
   - Indicateurs temps quasi-réel : volumes/canal, taux de matching, écarts ouverts, alertes actives, santé canaux.
   - Graphiques Recharts. Rafraîchissement ≤ 1 min (Redis pour les agrégats).
2. Module `reports` + front :
   - Rapport quotidien de réconciliation (PDF + Excel).
   - Rapport mensuel de synthèse.
   - Rapport réglementaire (format à préciser). Restriction de rôle.
3. Déploiement :
   - Finaliser les Dockerfiles (multi-stage builds).
   - docker-compose de production.
   - Documenter la procédure de déploiement.
   - Préparer le jeu de données de démonstration.

**Critère de réussite** : la chaîne complète tourne — ingestion → réconciliation → traitement écart → alerte par seuils → tableau de bord → rapport.

---

## 10. Instructions pour Claude Code

### Démarrage
- Commencer **toujours** par le jalon en cours (voir section 11 "État d'avancement").
- Avant de coder une tâche, vérifier qu'elle respecte les conventions (section 4) et les règles de gestion (section 6).
- Travailler par petits incréments, committer souvent avec des messages clairs.

### Règles impératives
- ❌ **Jamais** d'action corrective automatique depuis le moteur d'alertes (RG-10).
- ❌ **Jamais** de secrets/mots de passe en dur — toujours via variables d'environnement.
- ❌ **Jamais** stocker l'auth en localStorage côté front (cookies HttpOnly only).
- ❌ Pas de `any` en TypeScript.
- ✅ Toujours rendre l'ingestion et la réconciliation idempotentes.
- ✅ Toujours journaliser les actions sensibles (audit).
- ✅ Toujours lire les règles de matching/seuils depuis `RuleConfig`, jamais en dur.
- ✅ UI en français, code en anglais.

### Tests
- Tests unitaires sur la logique critique : moteur de matching, guards RBAC, idempotence.
- Au minimum un test e2e par jalon validant le critère de réussite.

### Documentation
- Mettre à jour le README du module concerné après chaque tâche.
- Capturer les écrans à la fin de chaque jalon (dossier `docs/screenshots/JX/`).
- Tenir à jour la section 11 ci-dessous.

---

## 11. État d'avancement (à mettre à jour)

| Jalon | Statut | Date | Notes |
|---|---|---|---|
| J0 — Socle | ✅ Terminé | 2026-06-18 | Monorepo + docker-compose + health-checks de bout en bout (4 conteneurs healthy depuis le retrait du service IA le 2026-07-02). |
| J1 — Ingestion | ✅ Terminé | 2026-06-18 | Schéma Prisma complet + migration + seed + ingestion CSV idempotente (2 connecteurs) + générateur synthétique. |
| J2 — Réconciliation | ✅ Terminé | 2026-06-19 | Moteur déterministe (RG-01→05, seuils RuleConfig) + sessions + écarts typés + écrans front (lancer, taux, tableau filtrable, liste écarts). Taux validé 92,3%. |
| J3 — Écarts & RBAC | ✅ Terminé | 2026-06-19 | Auth JWT (cookies HttpOnly, argon2) + guards RBAC (matrice §7) + workflow écarts (qualifier/résoudre/valider/escalader, RG-06/07) + audit append-only + escalade auto (RG-09) + écrans front par rôle. |
| J4 — Indicateurs & alertes | ✅ Terminé | 2026-07-02 | ~~Détection ML (retirée le 2026-07-02)~~ → moteur d'indicateurs (KPI par campagne, cache Redis, cron) + moteur d'alertes par règles/seuils (RuleConfig `alerting.rules`, évaluateur cron, alertes explicables, qualification RG-12) + onglet Pilotage + front Alertes. |
| J5 — Dashboard & déploiement | ✅ Terminé | 2026-06-19 | Tableau de bord Recharts (volumes/canal, taux, écarts, alertes, santé) avec cache Redis + rapports PDF/Excel (restriction rôle) + docker-compose prod + doc déploiement + script démo. |

> Légende : ⬜ À faire · 🟨 En cours · ✅ Terminé

### Journal de décisions (à compléter au fil de l'eau)
- _(ex. : 2026-05-12 — choix de bcrypt plutôt qu'argon2 pour compatibilité…)_
- 2026-06-18 (J0) — Images Docker basées sur `node:20-alpine` et `python:3.11-slim` conformément aux versions cibles, même si l'hôte local tourne en Node 24 / Python 3.13.
- 2026-06-18 (J0) — Backend préfixé `/api` ; routes santé : `/api/health` (liveness) et `/api/health/aggregate` (backend + ping service IA). Le front consomme l'agrégat via Server Component (URL interne Docker), jamais le service IA en direct.
- 2026-06-18 (J0) — `ai-service` minimal en J0 (FastAPI + `/health` uniquement) ; Prophet / Isolation Forest / joblib ajoutés en J4.
- 2026-06-18 (J0) — Frontend Next.js en build `standalone` pour une image runtime légère.
- 2026-06-18 (J0) — Port hôte PostgreSQL paramétrable (`POSTGRES_PORT`), mis à `5433` en dev (un autre conteneur occupait `5432`). Le réseau interne Docker reste sur `5432`.
- 2026-06-18 (J1) — Hash des mots de passe en **argon2** (plus robuste que bcrypt) — utilisé dès le seed, réutilisé en J3.
- 2026-06-18 (J1) — Montants en `BigInt` (FCFA) ; sérialisation JSON via `BigInt.prototype.toJSON = toString` dans `main.ts` (string côté API).
- 2026-06-18 (J1) — Idempotence par clé naturelle unique : `(externalRef, channelId)` pour les transactions, `(partnerRef, partnerId)` pour les règlements. Ré-upload → `skippedDuplicates`, 0 réinsertion.
- 2026-06-18 (J1) — Marchands inconnus créés à la volée à l'ingestion (pas de perte de transaction).
- 2026-06-18 (J1) — Image backend : `prisma generate` au build, `prisma migrate deploy` au boot du conteneur (migrations idempotentes).
- 2026-06-19 (J1/Docker) — Backend conteneurisé sur **node:20-slim (Debian)** et non Alpine : le moteur Prisma musl exige libssl 1.1 absente d'Alpine 3 → boucle de boot. `binaryTargets=["native","debian-openssl-3.0.x"]`.
- 2026-06-19 (J1/Docker) — `incremental` retiré du tsconfig et `*.tsbuildinfo` exclu du contexte Docker : un tsbuildinfo obsolète faisait que `nest build` n'émettait que les `.d.ts` (pas les `.js`) → `dist/main.js` absent.
- 2026-06-19 (J2) — Clé de rapprochement : règlement `partnerRef = STL-<externalRef>` ; le moteur retire le préfixe pour retrouver la transaction (RG-01).
- 2026-06-19 (J2) — Frais structurels portés par la colonne `fees` du règlement (montant brut = montant tx) → conformes à RG-02, ne génèrent pas d'écart de montant. Types d'écart : MISSING_PARTNER, MISSING_INTERNAL, TIMING, DUPLICATE.
- 2026-06-19 (J2) — Le front ne parle jamais au backend en direct : routes proxy Next.js (`/api/reconciliation/*`) côté serveur relaient vers l'URL interne Docker.
- 2026-06-19 (J3) — Auth : JWT signé (8h) stocké en cookie **HttpOnly** `access_token` ; `JwtStrategy` l'extrait du cookie. Guards globaux : `JwtAuthGuard` (sauf `@Public()`) puis `RolesGuard` (`@Roles(...)`).
- 2026-06-19 (J3) — Audit ciblé via `@Audit(action, entityType)` + intercepteur global (append-only, n'échoue jamais la requête). Pas de log de tout — uniquement les actions sensibles.
- 2026-06-19 (J3) — RG-06 (validation superviseur) et RG-07 (un resolver ne valide pas son propre ajustement) appliqués dans `DiscrepancyService.validateAdjustment`.
- 2026-06-19 (J3) — Escalade auto (RG-09) : cron horaire `@nestjs/schedule`, délai lu depuis RuleConfig `discrepancy.autoEscalationHours`.
- 2026-06-19 (J3) — Front : proxy générique `/api/backend/[...path]` transmet le cookie HttpOnly au backend ; `lib/api.ts` (Server Components) relaie aussi le cookie via `next/headers`.
- 2026-06-19 (J4) — Détection canal : approche **série temporelle interprétable** (médiane ± k·MAD, z-score robuste) plutôt que Prophet — bien plus léger à conteneuriser, conforme à « simple + interprétable > complexe » du cahier. Détection marchand : **Isolation Forest** (scikit-learn) entraîné au démarrage (lifespan) et sérialisé en `artifacts/*.joblib`.
- 2026-06-19 (J4) — Service IA stateless, **aucune écriture en base** (RG-10) ; le backend (module anomaly) agrège (SQL `date_trunc`/features marchand), appelle l'IA, stocke les `Alert` avec criticité et trie par sévérité (RG-11). Qualification CONFIRMED/FALSE_POSITIVE/WATCHING (CU-11, RG-12).
- 2026-06-19 (J4) — Détection planifiée toutes les 30 min (`@nestjs/schedule`) + déclenchement manuel via `/api/anomalies/run`.
- 2026-06-19 (J5) — Dashboard : agrégats mis en cache Redis (TTL 30s, ENF-03) avec dégradation gracieuse si Redis indisponible. Graphiques Recharts (client) rafraîchis toutes les 60s.
- 2026-06-19 (J5) — Rapports : Excel (exceljs) accessible à tous, PDF (pdfmake, marqué réglementaire) restreint SUPERVISOR/ADMIN (§7). Proxy front binaire dédié `/api/backend/reports/[file]`.
- 2026-06-19 (J5) — Déploiement : `docker-compose.prod.yml` (override) masque postgres/redis/ai-service de l'hôte, `NODE_ENV=production`, `restart: always`. Doc dans `infra/DEPLOYMENT.md`, jeu de démo `infra/seed-demo.sh`.
- 2026-06-19 (Post-J5/UI) — Refonte du front avec **shadcn/ui** (Radix + Tailwind tokens HSL, mode sombre par défaut + clair). Layout à sidebar (`AppShell` + `AppSidebar`), composants `components/ui/*`, badges sémantiques. Les 6 pages + login refondues.
- 2026-06-19 (Post-J5/Admin) — Module **admin** (F6, réservé ADMIN §7) : CRUD utilisateurs (argon2, désactivation sans suppression pour préserver l'audit) + édition des `RuleConfig` (ENF-15). Écran front `/admin` (gestion users + règles), actions auditées.
- 2026-06-25 (Refonte/Campagnes — branche `refonte/campagnes`) — Refonte vers un modèle **piloté par campagne** (cf. `docs/CONCEPTION-CAMPAGNES.md`). Canevas pivot `LedgerEntry` (side LEFT/RIGHT), sources configurables (CSV/Excel/SQL/API), staging avant chargement, 4 types de réconciliation, règles paramétrables par campagne, IA enrichie. Livraison en 6 lots.
- 2026-06-25 (Lot 1) — Schéma campagnes (Campaign+rules, DataSource, ImportBatch, LedgerEntry, MatchRun, MatchResult, CampaignDiscrepancy) + migration `campaigns`. Module `campaign` (CRUD + règles par défaut selon le type + édition à tout moment). Front : liste `/campaigns`, création (type→règles), détail à onglets, éditeur de règles. Ancien modèle (Transaction/Settlement) conservé temporairement, retiré au Lot 3.
- 2026-07-02 (Campagnes/Règles) — Stratégie de rapprochement **exclusive** par campagne (`strategy`: NORMALIZATION ou MANUAL) + suggestions d'appariement en aide au résidu (`assist`). Éditeur de règles double-mode (formulaire ↔ JSON synchronisés). Onglets « Manuel & IA » et « Écarts » fusionnés dans « Rapprochement ».
- 2026-07-02 (**Multi-structures**) — Chaque structure s'inscrit publiquement (`/register` → POST `/auth/register`) : création de l'organisation + son créateur en **ADMIN** + ses règles par défaut, connexion immédiate. L'ADMIN crée ensuite son SUPERVISOR et son ANALYST (écran Admin, cloisonné). `organizationId` porté par User/Campaign/RuleConfig/AuditLog (migration `organizations`, backfill « Structure Démo ») et embarqué dans le JWT. Cloisonnement : garde `CampaignOwnershipGuard` sur toutes les routes `:campaignId` (campagne étrangère = 404), listes/dashboard/alertes/audit/règles/rapports filtrés par structure, cache Redis par structure. Testé : isolation croisée complète (31/31 e2e).
- 2026-07-02 (**Recentrage du thème**) — Nouveau thème : « Conception et mise en œuvre d'une plateforme intelligente de réconciliation automatique des transactions de paiement ». **Retrait complet du service IA** (Python/FastAPI, détecteurs canal/marchand, réentraînement) au profit d'un **moteur d'indicateurs** (module `indicators` : KPI par campagne, agrégations SQL, cache Redis TTL 60 s, cron 5 min) et d'un **moteur d'alertes par règles/seuils** (module `alerting` : règles dans RuleConfig `alerting.rules` — métrique/opérateur/seuil/criticité/fenêtre —, évaluateur cron 10 min, alertes explicables, aucune action auto RG-10). Les suggestions d'appariement sont réimplémentées en TypeScript (similarité de Levenshtein + proximité de montant — déterministe). Migrations : `remove_ml_fields` (Alert.score, aiSuggestion, aiCategory supprimés ; aiRiskScore → riskScore), `alert_scope_campaign` (scope CAMPAIGN). La stack passe de 5 à 4 conteneurs. L'IA devient une **perspective d'évolution** (section « Perspectives »).
- 2026-07-13 (Campagnes/Règles — retrait de la stratégie MANUAL) — Le champ `strategy` (NORMALIZATION | MANUAL) de `MatchingRules` est supprimé : le rapprochement déterministe (`runMatching`) s'applique désormais **toujours**. `manualKeys` renommé `matchingKeys` (clé de rapprochement par côté gauche/droite, toujours active, plus conditionnée à une stratégie) — le formulaire correspondant dans l'éditeur de règles n'est plus masqué. À l'upload d'une source, si `matchingKeys[côté]` est déclarée et correspond à une colonne du fichier, elle **pré-remplit automatiquement** le champ « Référence » du mapping de colonnes (au lieu de dépendre uniquement de l'heuristique `guessMapping`, source du bug « référence manquante » constaté avec des fichiers Orange Money dont la colonne clé — ex. `third_party_trans_id` — n'était pas devinée). Le mapping reste modifiable dans l'écran d'import. Les suggestions par similarité (`assist`) et l'appariement manuel restent disponibles comme aide au résidu non rapproché, indépendamment de tout mode. Migration de données (pas de schéma Prisma, JSON `Campaign.rules`) : `strategy` retiré, `manualKeys` renommé `matchingKeys` sur les 9 campagnes existantes. e2e : 31/31 (script mis à jour pour ne plus référencer `strategy`).
- 2026-09-17 (Campagnes/Types — retrait de la validation externe et de la validation & export) — Les types de campagne `EXTERNAL_VALIDATION` et `VALIDATION_EXPORT` sont supprimés : seuls `TRANSACTION_SETTLEMENT` et `TRANSACTION_PAYMENT` subsistent, le rapprochement LEFT↔RIGHT étant le cœur du thème. Retirés : le moteur `runExternalValidation`, la méthode `MatchService.validate()` avec ses exports de liste validée (`export.csv`/`export.xlsx`) et l'endpoint `POST /match/validate`, les champs de règles `statusMapping` et `validation` (`maxAmount`, `requireNoAnomaly`, `riskScoreThreshold`, `exportFormat`), le composant front `ValidationExport`. Migration `remove_validation_campaign_types` : PostgreSQL ne sachant pas retirer une valeur d'enum, le type est recréé et la colonne `Campaign.type` rebasculée (aucune campagne n'utilisait les deux valeurs retirées, vérifié avant migration). e2e : 39/39.
- 2026-09-21 (Alertes — correction + détail) — **Bug corrigé** : une alerte `RESOLVED` ou `FALSE_POSITIVE` était recréée en `OPEN` au recalcul suivant si la condition restait vraie. Le filtre anti-doublon d'`AlertEvaluatorService.evaluate()` ne couvrait que `CONFIRMED`/`WATCHING`/`ESCALATED` ; `RESOLVED` et `FALSE_POSITIVE` y sont ajoutés. Une cible qualifiée reste désormais muette sur cette métrique, et la ligne de résolution reste visible dans la liste (conséquence assumée : plus de réouverture automatique si le problème réapparaît plus tard). **Détail d'alerte** : nouvel endpoint `GET /alerts/:id/entries?ref=` (`AlertingService.entries`) qui redescend de l'agrégat au registre selon la portée — `CHANNEL` → `category`, `SOURCE` → `sourceId`, `CAMPAIGN` → tout le registre — écarts en tête, 100 lignes max, avec recherche partielle insensible à la casse sur `externalRef` **et** `matchingKey`. Front : carte d'alerte cliquable ouvrant `AlertDetailDialog` (règle dépliée : métrique, opérateur, seuil, fenêtre, valeur observée + tableau des lignes concernées avec champ de recherche) ; les boutons d'action stoppent la propagation pour ne pas ouvrir le détail. e2e : 42/42 (3 nouveaux — non-recréation d'une alerte qualifiée, détail, recherche par référence).
- 2026-09-21 (Indicateurs — historisation & seuils adaptatifs) — Nouveau modèle `IndicatorSnapshot` (migration `indicator_snapshots`) : relevé horodaté `(campaignId, metric, targetId, value, capturedAt)`, écrit par le **cron seul** (5 min) et non par `refresh()` — ce dernier est aussi appelé à chaque évaluation d'alerte et à chaque affichage hors cache, l'y brancher fausserait la cadence de la série. Rétention 30 jours, purge quotidienne (3h). Service `IndicatorHistoryService` : `serie()`, `stats()` (médiane, **MAD**, min/max) et endpoint `GET /campaigns/:id/indicators/history?metric=&target=&days=`. **Seuils adaptatifs** : `AlertRule` porte `mode` (FIXED par défaut — rétrocompatible), `k` (sensibilité, défaut 3) et `minSamples` (défaut 10). En ADAPTIVE, le seuil vaut `médiane ± k·MAD` selon le sens de l'opérateur, avec **repli sur le seuil fixe** si la série est plus courte que `minSamples` (un seuil calibré sur 3 relevés serait plus arbitraire que le seuil métier). MAD plutôt qu'écart-type : les valeurs aberrantes qu'on cherche à détecter ne doivent pas gonfler la mesure de dispersion. `explain()` cite l'origine du seuil (médiane, k, MAD, nombre de relevés) — l'explicabilité vaut aussi pour un seuil calculé. Éditeur Admin étendu (mode, k, relevés minimum). Validé : canal stable à 10 % (historique 9-11 %) → aucune alerte ; dérive à 40 % avec seuil fixe à 50 % → **alerte déclenchée par le seuil calibré à 13 %**, que le seuil fixe n'aurait pas vue. e2e : 44/44 (2 nouveaux).
- 2026-09-21 (Pilotage — courbes de tendance & tests unitaires) — Composant `IndicatorTrend` dans l'onglet Pilotage : courbe Recharts d'une métrique (au choix, par canal pour les métriques ventilées, fenêtre 24 h / 7 j / 30 j) avec **bande de normalité** `médiane ± k·MAD` tracée en fond et médiane en pointillés. La bande est la lecture visuelle du calibrage adaptatif : un point qui en sort est exactement ce qu'une règle ADAPTIVE signale — le graphe rend la décision du moteur vérifiable à l'œil. **Tests unitaires** : Jest n'avait aucune configuration dans `package.json` (d'où 0 test jusqu'ici) ; ajoutée (`rootDir: src`, `ts-jest`). 17 assertions sur les fonctions pures de décision — `compare()` (dont le cas limite « valeur exactement au seuil » avec GT), `adaptiveThreshold()` (sens de la borne selon l'opérateur, k par défaut, MAD nul), `explain()` (seuil calibré affiché et non le repli, origine du seuil citée) et `medianAbsoluteDeviation()` (insensibilité à une valeur aberrante, **comparaison chiffrée avec l'écart-type** qui justifie le choix du MAD). Vérifiées par mutation : inverser le sens du calibrage fait tomber 2 tests. Lancées en tête de `docs/e2e-check.sh`. Suite : 45/45 (17 unitaires + 28 e2e).
- 2026-09-21 (Évaluation chiffrée & boucle RG-12) — **Banc d'évaluation** `prisma/evaluate-alerting.ts` (`npm run evaluate:alerting`) : 200 canaux simulés à baselines hétérogènes (2 % à 18 % d'échec ordinaire), 15 % en incident (vérité terrain), 30 relevés d'historique, générateur pseudo-aléatoire à graine fixe (reproductible). Compare seuil FIXE et seuil ADAPTATIF sur les mêmes données, sur 3 intensités d'incident, et publie précision / rappel / F1 / matrice de confusion. **Résultat marquant** : sur une dérive légère (×2), le seuil fixe ne détecte que 40 % des incidents contre 100 % pour l'adaptatif, avec une précision *meilleure* (96,8 % vs 92,3 %) — le seuil unique est aveugle aux canaux dont la baseline est basse. **Boucle RG-12** : `AlertingService.qualificationReport()` + `GET /alerts/qualification-report` (SUPERVISOR/ADMIN) agrège par métrique/cible ce que les humains ont tranché et calcule un taux de faux positifs sur les **seules alertes jugées** (une alerte ouverte n'est ni un succès ni un faux positif), avec recommandation prudente (aucune conclusion sous 3 qualifications). Écran `QualificationReport` sous l'éditeur de règles dans Admin. Aucun seuil n'est modifié automatiquement (RG-10) : le système mesure, l'ADMIN décide. e2e : 47/47.
- 2026-09-21 (Correctif — tri des lignes d'une alerte) — Le détail d'alerte affichait les lignes rapprochées avant les écarts, à l'inverse de l'intention. Cause : PostgreSQL trie un enum par **ordre de déclaration** (`STAGED, LOADED, MATCHED, UNMATCHED, DISCREPANCY`) et non alphabétiquement, donc `status: 'asc'` plaçait `MATCHED` en tête. Corrigé en `desc`. Détecté en testant le rendu réel des écrans, pas par les tests (aucun ne portait sur l'ordre).
- 2026-09-21 (Écarts — workflow de traitement & validation des ajustements, RG-06/RG-07) — Le workflow était **modélisé mais jamais câblé** depuis J3 (champs `assignedTo`/`resolvedBy`/`validatedBy`, statut `TO_ADJUST` et badges présents, aucun code ne les écrivait). Implémenté : `DiscrepancyService` + `DiscrepancyController` (`campaigns/:id/discrepancies`), parcours OPEN → IN_PROGRESS → TO_ADJUST → RESOLVED, sorties DISCARDED / ESCALATED. **RG-06** : `validate`/`reject` réservés au `SUPERVISOR` (l'ADMIN reçoit 403 — il ne traite pas les écarts, §7). **RG-07** : `validateAdjustment` refuse (400, message explicite) si `resolvedBy === userId`, et l'UI masque les boutons en affichant la raison plutôt que de laisser l'utilisateur buter sur un refus. Justification obligatoire (`MinLength(5)`) sur proposition, refus et mise à l'écart (RG-08). Un refus efface `resolvedBy` et conserve le motif : la reprise est une nouvelle proposition à part entière. **Correction critique associée** dans `MatchService.run()` : la purge passait `deleteMany({ campaignId })` sur *tous* les écarts — tout traitement humain aurait disparu au recalcul suivant. Restreinte aux écarts `OPEN`, avec exclusion des paires `(leftEntryId, rightEntryId)` déjà porteuses d'une décision pour éviter les doublons. Vérifié : 2 écarts résolus + 1 en cours, identiques avant et après un `match/run`. Écran `DiscrepancyWorkflow` dans l'onglet Rapprochement. e2e : 54/54 (7 nouveaux).
- 2026-09-21 (Front — hydratation & fuseau) — Deux correctifs trouvés en testant dans un vrai Chrome : (1) `formatDate()` appelait `toLocaleString('fr-FR')` sans fuseau, donc un Server Component formatait en UTC (fuseau du conteneur) et le navigateur re-formatait en local → chaînes différentes ; fuseau fixé à `Africa/Ouagadougou` (référence métier UEMOA). (2) `next-themes` ajoutait `class="dark"` sur `<html>` après l'hydratation ; le thème par défaut étant fixe, la classe est désormais rendue côté serveur. Il subsiste des avertissements React #418/#423 sur les pages authentifiées : React abandonne l'hydratation et re-rend côté client, **sans effet visible** (KPI, graphiques et interactions vérifiés au clic). Non bloquant, laissé en l'état.
- 2026-09-22 (Alertes — séparation des tâches à la clôture) — Un superviseur pouvait clôturer une alerte qu'il avait lui-même escaladée : un jugement sans contradicteur. La règle de RG-07 (jusque-là limitée aux ajustements financiers) est étendue aux investigations sur alerte, à la demande de l'utilisateur. Nouveau champ `Alert.escalatedBy` (migration `alert_escalated_by`) — `qualifiedBy` portait le premier qualifiant, pas l'escaladeur, donc ne pouvait pas servir. `resolveAlert()` refuse (400, message explicite) si `escalatedBy === userId` ; `AlertActions` masque le bouton « Résoudre » et affiche la raison. Distinction conservée dans la doc : une **alerte** est une investigation (pas d'enjeu financier direct), un **écart** est un ajustement de montant — les deux exigent désormais un second regard, mais pour des motifs différents. e2e : 55/55.
- 2026-09-22 (Alertes — qualification en lot) — `POST /alerts/qualify-batch` (`AlertingService.qualifyBatch`, ANALYST/SUPERVISOR, audité `ALERT_QUALIFY_BATCH`) : un même statut appliqué à une sélection. **Limité aux qualifications** (`CONFIRMED`, `FALSE_POSITIVE`, `WATCHING`) — un statut hors de cette liste est refusé (400). L'escalade a reçu son propre endpoint le lendemain (voir entrée suivante) ; la clôture reste individuelle. Deux garde-fous : seules les alertes encore `OPEN` sont modifiées (re-qualifier effacerait le jugement d'un autre — les alertes déjà tranchées sont comptées en `skipped`), et le `where` filtre par `organizationId` donc une alerte étrangère est ignorée sans que la réponse révèle son existence (`updated: 0`). Plafond de 500 par lot. Front : case à cocher sur les alertes ouvertes, « Tout sélectionner », barre d'actions avec le décompte et un rappel que l'escalade reste individuelle ; la case stoppe la propagation pour ne pas ouvrir le détail. e2e : 59/59 (4 nouveaux).
- 2026-09-22 (Alertes — escalade en lot avec note commune) — `POST /alerts/escalate-batch` (`escalateBatch`, ANALYST/SUPERVISOR, audité `ALERT_ESCALATE_BATCH`) : une sélection d'alertes escaladée en une action, avec **une seule note d'investigation** pour le groupe. Revient sur le choix de la veille d'exclure l'escalade du lot : ce qui la justifiait était la note individuelle — or elle est ici mutualisée, et l'escalade reste **nominative** (`escalatedBy` renseigné sur chaque alerte), donc la séparation des tâches à la clôture s'applique exactement comme pour une escalade unitaire (vérifié : un superviseur qui escalade en lot ne peut pas clôturer). Seules les alertes **déjà examinées** (`CONFIRMED`, `WATCHING`) partent — escalader une alerte `OPEN` transmettrait au superviseur un travail d'analyse non fait, un `FALSE_POSITIVE` n'a rien à transmettre ; les autres sont comptées en `skipped`. Note obligatoire (`MinLength(5)`, RG-08). Front : la sélection couvre désormais deux populations (à qualifier / à escalader), les boutons s'affichent selon ce que la sélection permet avec leur décompte, et l'escalade ouvre une zone de note commune avant confirmation. e2e : 64/64 (5 nouveaux).

---

- 2026-09-24 (Sources API — mode « rattrapage progressif ») — Second mode de fenêtrage pour une source API, exclusif du mode glissant existant. `computeCatchUpWindow(cursor, maxBlockMinutes?)` (`import/connectors.ts`) calcule `[curseur ; min(maintenant, curseur + maxBlockMinutes)]`, `null` si le curseur a déjà rattrapé le présent. `ScheduleConfig` gagne `catchUpFrom` (date de départ fixée une fois par l'utilisateur), `catchUpBlockMinutes` (taille max d'un bloc par cycle, pour ne pas rattraper des mois d'un coup) et `cursorFrom` (progression, géré par le backend). `runScheduledImports()` n'avance `cursorFrom` qu'après un import **réussi** — en cas d'échec, le cycle suivant repart du même point plutôt que de sauter la période. Un cycle sans rien à faire renvoie `{ caughtUp: true }` (distinct d'un import vide/échoué) ; le front l'affiche comme un message informatif, pas une erreur. Validé en conditions réelles : curseur avançant de 24h/cycle avec un bloc borné (`2024-12-11`→`12`→`13`…), puis rattrapant la milliseconde près du présent une fois la date de départ proche de « maintenant », et redevenant dû après quelques secondes d'écart. 5 tests unitaires sur `computeCatchUpWindow` (dont la propriété centrale : redevient actif dès qu'un peu de temps s'écoule après rattrapage), vérifiés par mutation. e2e : 64/64 (inchangé, aucune régression).
- 2026-09-24 (Jeux de données réels — serveurs de test) — Deux bases PostgreSQL (`arzeka_source`, `pgw_source`) chargées via `COPY` depuis `data/arzeka_api.transaction.20260101/` (17 fichiers, 2 269 080 lignes) et `data/pgw_20241201_to_20260428/` (107 fichiers, 5 092 513 lignes), 0 échec. Deux serveurs Express (`data-servers/arzeka-server` port 4001, `data-servers/pgw-server` port 4002) exposant `GET /transactions?from=&to=&status=&limit=&offset=` — servent de source `DataSource kind=API` pour tester import manuel et auto-import (glissant ou rattrapage) avec de vrais volumes. Clé de rapprochement vérifiée entre les deux : `arzeka_mapped_order_id` (Arzeka) = `third_party_mapped_order_id` (PGW). Détail dans `data-servers/README.md`.

- 2026-09-28 (Infra — backend déclaré unhealthy au démarrage) — Cause diagnostiquée à partir des logs horodatés : ~30 s de silence entre la fin des migrations Prisma et le démarrage de Nest, coïncidant avec `postgres-container` (externe, `host.docker.internal`, hors du `depends_on` de Compose puisque non géré par lui) qui redémarrait au même moment. Le `start_period` du healthcheck backend (15 s) ne couvrait pas cet aléa : Compose déclarait `unhealthy` pendant que Nest attendait encore la connexion, ce qui bloquait le frontend (`depends_on: backend condition: service_healthy`) et affichait *"dependency failed to start: container reconciliation-backend is unhealthy"*. Pas un défaut de code — le backend démarre normalement une fois connecté (confirmé : `Starting Nest application...` → `successfully started` en ~2 s). `start_period` porté à 60 s sur le service backend. Validé par un arrêt/redémarrage complet à froid : `Healthy` avant que le frontend ne démarre, stack up en ~74 s. e2e : 66/66 (inchangé).

- 2026-09-28 (Écarts — pagination des listes) — `Traitement des écarts` et `Écarts détectés` (onglet Rapprochement) chargeaient jusqu'à 500 lignes d'un coup (`take: 500` en dur côté backend, `.slice(0, 200)` côté front pour l'un des deux), avec une jointure sur les entrées gauche/droite pour le second — lent dès qu'une campagne accumule des écarts (observé : 945 sur AvePLUS2). `DiscrepancyService.list()` et `MatchService.listDiscrepancies()` acceptent désormais `page`/`pageSize` (défaut 50, plafond 200) et renvoient `{ items, total, page, pageSize }` au lieu d'un tableau brut. `MatchService.discrepancyTable()` (base des exports CSV/Excel) en est délibérément exclue — un export doit couvrir tous les écarts, pas une page — via une méthode privée `allDiscrepanciesEnriched()` extraite en commun avec l'enrichissement gauche/droite (`enrichDiscrepancies()`). Nouveau composant partagé `PaginationBar` (précédent/suivant + décompte), intégré aux deux écrans ; sur `MatchManager`, les écarts sont chargés indépendamment de stats/catégories/runs (jointure coûteuse isolée du reste, page réinitialisée à 1 après un nouveau `match/run` puisque tout est recalculé). Validé sur un jeu de 130 écarts : pagination 50/50/30 correcte, plafond de pageSize respecté, export CSV toujours complet (130 lignes) indépendamment de la pagination d'affichage. e2e : le script utilisait le tableau brut renvoyé par ces endpoints à 5 endroits — adapté à la nouvelle forme `{items, total}` ; 66/66 (inchangé en nombre, stable sur deux exécutions). Taille de page par défaut ramenée à 30 (backend et front, les deux écrans) le jour même à la demande de l'utilisateur.

- 2026-09-28 (Rapprochement — écarts détectés / traitement en onglets séparés) — `MatchManager` (Écarts détectés) et `DiscrepancyWorkflow` (Traitement des écarts) étaient empilés verticalement dans l'onglet « Rapprochement », chacun pouvant afficher des centaines de lignes (jusqu'à 945 écarts observés) — page très longue à parcourir. Nouveau composant `ReconciliationTabs` : trois sous-onglets (Écarts détectés / Traitement des écarts / Appariement manuel), `MatchManager` par défaut. Dans `DiscrepancyWorkflow`, le sélecteur de statut (`Select`) devient lui aussi des `Tabs` (Ouverts / En cours / À valider / Résolus / Écartés / Escaladés) — même filtre, présenté en onglets plutôt qu'en menu déroulant. e2e : 66/66 (inchangé, aucune API modifiée).

- 2026-09-28 (Rapprochement — bandeau/stats sortis de l'onglet Écarts détectés) — Le bandeau de lancement (mode + bouton) et les 4 indicateurs (Taux de matching, Rapprochées, À traiter, Écarts) vivaient dans `MatchManager`, donc à l'intérieur du sous-onglet « Écarts détectés » créé le jour même — pas visibles depuis « Traitement des écarts » ou « Appariement manuel ». `MatchManager` scindé : `RunControlBar` (bandeau + stats, nouveau) monte désormais au niveau de `ReconciliationTabs`, au-dessus des sous-onglets, commun aux trois ; `MatchManager` ne garde que la liste paginée des écarts. Les deux communiquent via un `refreshKey` levé dans `ReconciliationTabs` (incrémenté après un run réussi) plutôt qu'un état partagé — un run recalcule tout le registre, la liste doit se recharger même si son onglet n'est pas actif au moment du clic. e2e : 66/66 (inchangé, aucune API modifiée).

- 2026-09-28 (Traitement des écarts — références + formulaire adapté au type) — Deux manques signalés par l'utilisateur. (1) `DiscrepancyService.list()` renvoyait `CampaignDiscrepancy` brut (`leftEntryId`/`rightEntryId`, pas les références) : impossible de savoir quelle transaction on traite. Enrichi via `enrichDiscrepancies()` (même motif que `MatchService`, sur Écarts détectés) — deux colonnes `Transaction (gauche)`/`Contrepartie (droite)` (référence, montant, date). (2) Le formulaire « Proposer un ajustement » était identique quel que soit le type d'écart. Le champ montant est masqué pour `MISSING_INTERNAL`/`MISSING_PARTNER`/`DUPLICATE` — pas de contrepartie à chiffrer l'une contre l'autre, un montant y serait trompeur — et le placeholder de justification varie par type (ex. TIMING : « précisez le nombre de jours de dépassement »). Le contrat de l'API est inchangé (`amountGap` reste optionnel) : c'est une adaptation d'interface, pas une nouvelle règle métier. e2e : 66/66 (inchangé).

- 2026-09-28 (Traitement des écarts — disposition des actions) — Jusqu'à 4 boutons (Prendre en charge, Proposer un ajustement, Écarter, Escalader) en `flex-wrap justify-end` dans une cellule de tableau désormais plus étroite (8 colonnes depuis l'ajout des références) : casse en deux lignes désordonnées, boutons de tailles différentes mal alignés. Colonne Actions restructurée en deux niveaux : l'action principale (Prendre en charge / Proposer un ajustement / Valider-Refuser selon l'étape) reste un bouton pleine largeur dans une colonne contrainte (`w-48`) ; les actions secondaires (Écarter, Escalader) deviennent des liens texte discrets alignés sur une ligne, séparés par une bordure plutôt que noyés parmi des boutons de même poids visuel. e2e : 66/66 (inchangé, aucune API modifiée — vérifié aussi dans le bundle compilé que les nouvelles classes sont servies).

- 2026-09-28 (Traitement des écarts — correctif du champ montant conditionnel) — La règle posée le jour même (masquer le montant pour `MISSING_INTERNAL`/`MISSING_PARTNER`/`DUPLICATE`) oubliait `TIMING` : signalé par l'utilisateur sur un écart réel où les deux montants étaient identiques (10 000 FCFA des deux côtés), seule la date dépassant la fenêtre. Vérifié à la source (`campaign-matcher.ts`) : **seul `FEES` porte un `amountGap` calculé** à la détection — tous les autres types (`TIMING`, `MISSING_INTERNAL`, `MISSING_PARTNER`, `DUPLICATE`) ont toujours `amountGap: null`. Logique inversée : `AMOUNT_ADJUSTABLE_TYPES` (liste positive, `{'FEES'}`) remplace `NO_AMOUNT_TYPES` (liste négative incomplète) — moins sujet à l'oubli d'un type à mesure que le moteur évolue. e2e : 66/66 (inchangé).

- 2026-09-28 (Traitement des écarts — validation directe pour TIMING) — Même après avoir masqué le champ montant, le formulaire de proposition redemandait une justification pour TIMING alors que le moteur l'a déjà écrite (`d.comment`, ex. « Hors fenêtre: 3 jours (max 2) ») — la contrepartie existe, le montant correspond, seule la date dépasse la fenêtre : rien à faire dire à l'utilisateur qu'il ne sait pas mieux formuler que le système. Bouton « Valider le délai » dédié à ce type : un clic envoie directement `propose` avec le `comment` de l'écart comme justification, sans ouvrir de formulaire — RG-08 (trace explicite de toute décision) reste respecté puisque le motif est conservé, simplement il n'est pas resaisi. Les autres types gardent le formulaire (« Proposer un ajustement ») : `MISSING_INTERNAL`/`MISSING_PARTNER` n'ont pas de contrepartie retrouvée — un clic seul y serait risqué (clôture sans investigation) — et `FEES` exige un vrai chiffrage humain. e2e : 66/66 (inchangé).

- 2026-09-28 (Traitement des écarts — recherche par référence) — Pas de moyen de savoir si une transaction précise fait partie des écarts en attente, sans parcourir toutes les pages. `DiscrepancyService.list()` gagne un paramètre `ref` : recherche partielle insensible à la casse sur `externalRef`, des deux côtés (gauche et droite), combinable avec le filtre de statut. `CampaignDiscrepancy` ne porte pas de relation Prisma vers `LedgerEntry` (juste `leftEntryId`/`rightEntryId` bruts) — la recherche résout d'abord les id des lignes dont la référence correspond, puis filtre les écarts sur `OR: [{leftEntryId: {in}}, {rightEntryId: {in}}]` ; un tableau d'id vide court-circuite en `total: 0` plutôt qu'un `OR` vide qui renverrait tout. Front : champ de recherche sous les onglets de statut, débounce 350 ms, effacement en un clic, message distinct « aucun écart ne correspond à… » vs « aucun écart pour ce filtre ». e2e : 68/68 (2 nouveaux — trouve une référence réelle, aucune fausse correspondance sur une référence inexistante).

- 2026-09-29 (Traitement des écarts — escalade automatique RG-09 + ancienneté) — RG-09 (« écart non traité au-delà d'un délai configurable → escalade auto au superviseur ») était **modélisé mais jamais câblé** pour le modèle par campagnes (existait en J3 sur l'ancien modèle `Discrepancy`, perdu à la refonte). Nouveau `discrepancy-escalation.config.ts` : config `{enabled, afterHours}` dans `RuleConfig` (clé `discrepancy.escalation`, défaut 48h, éditable ADMIN via le `PATCH /admin/rules/:key` générique existant — même motif que `alerting.rules`, pas de nouvel endpoint d'édition). `DiscrepancyService.escalateOverdue(campaignId)` fait passer `OPEN`/`IN_PROGRESS` → `ESCALATED` au-delà du délai, avec un commentaire explicite citant RG-09 ; `updatedAt` sert de référence d'ancienneté, donc un écart activement pris en charge (`take`) n'est pas escaladé à tort. Cron horaire (`@Cron(EVERY_HOUR) scheduledEscalation()`, granularité suffisante pour un délai en heures) parcourt les campagnes ayant des écarts en cours. Endpoint manuel `POST /campaigns/:id/discrepancies/escalate-overdue` ajouté en miroir de `alerts/run` (démonstrable sans attendre le cron, idempotent). Aucune donnée financière modifiée (RG-10) : seul le statut et un commentaire changent. Front : badge « Ouvert depuis Nj » sur `DiscrepancyWorkflow` (coloré neutre/ambre/rouge à 0/1-2/3+ jours), affiché uniquement pour `OPEN`/`IN_PROGRESS` — seuils de couleur volontairement indicatifs, non asservis à `afterHours` (le badge est un repère visuel rapide, l'escalade auto reste la seule source de vérité pour le déclenchement réel). e2e : nouvelle section « 4c. Escalade automatique des écarts » (écart vieilli à 72h via `UPDATE` direct pour tester sans attendre le cron, ré-exécution idempotente, désactivation via `enabled=false`). 72/72 (4 nouveaux).

- 2026-09-29 (Traitement des écarts — actions en lot + regroupement par type) — Deux propositions issues d'une recherche sur les bonnes pratiques de réconciliation (Duco, M2P, Formance, Kani Payments) : traiter les écarts un par un est un travail mécanique sans valeur ajoutée dès qu'un incident en génère des dizaines d'un coup, exactement le constat qui avait justifié la qualification en lot des alertes. **Actions en lot** (`POST .../discrepancies/batch`, `BatchActionDto`) volontairement restreintes à trois gestes mécaniques : `take` (prise en charge), `discard` (écarté, justification commune obligatoire RG-08) et `validate-timing` (même geste que le bouton individuel « Valider le délai » — passe en `TO_ADJUST`, **pas** `RESOLVED` : RG-06 continue de s'appliquer, le lot ne raccourcit jamais la validation superviseur). Proposer/valider un ajustement FEES chiffré reste explicitement hors du lot — chaque ligne y engage un jugement propre. Chaque écart est filtré par son éligibilité réelle (`BATCH_ELIGIBLE`, dupliqué à l'identique front/back) ; une ligne non éligible est comptée en `skipped`, jamais forcée. **Regroupement par type** : `GET .../discrepancies/counts-by-type` (sur OPEN/IN_PROGRESS uniquement) et un paramètre `type` ajouté à `list()` — un incident récurrent (40 TIMING du même partenaire) se repère d'un coup d'œil via des puces cliquables au-dessus du tableau, qui filtrent la liste et alimentent la sélection en lot. Front : case à cocher par ligne (limitée à la page courante — cohérent avec la pagination), barre d'actions avec décompte par geste, compteurs sur les onglets de statut (`GET .../discrepancies/counts`, déjà exposé mais jusque-là inutilisé côté écran). e2e : nouvelle section 4d, campagne dédiée à 3 TIMING garantis (montants identiques, décalage de date déterministe) pour tester regroupement, lot, idempotence du lot et scope par campagne sans dépendre de l'état laissé par les sections précédentes. 81/81 (9 nouveaux).

- 2026-09-29 (Traitement des écarts — suggestions FEES par historique partenaire) — Dernier volet du triptyque « Priorité 3 » (les compteurs par onglet de statut avaient déjà été livrés avec les actions en lot). Un ajustement FEES chiffré (barème de frais partenaire) est souvent récurrent : `DiscrepancyService.suggestFeeAdjustment()` regarde les FEES déjà **résolus** sur la **même source droite** (le partenaire porte le barème, pas la campagne entière — deux partenaires distincts n'ont aucune raison de partager un tarif) dont l'`amountGap` est proche (±5 %, ±1 FCFA en dessous) de celui de l'écart en cours, et renvoie la justification la plus fréquente parmi ces précédents. `null` si aucun antécédent suffisamment proche — pas de suggestion hasardeuse. Toujours une aide au remplissage (RG-10) : `GET .../discrepancies/:id/suggest-adjustment`, jamais écrit automatiquement — l'instructeur voit la suggestion dans le formulaire de proposition et clique « Utiliser la suggestion » ou l'ignore. e2e : nouvelle section 4e (aucune suggestion avant tout précédent résolu, suggestion correcte après résolution d'un premier cas du même partenaire, décompte des occurrences). 84/84 (3 nouveaux).

- 2026-09-29 (Traitement des écarts — mini tableau de bord, export filtré, raccourci depuis une alerte de canal) — Dernière priorité (4/4) du plan d'amélioration de « Traitement des écarts ». **Mini tableau de bord** : `GET .../discrepancies/summary` (charge active OPEN+IN_PROGRESS, âge moyen en jours sur ces mêmes écarts, ajustements `TO_ADJUST` en attente depuis plus de 7 jours — seuil dédié, distinct de `discrepancy.escalation.afterHours` qui mesure autre chose : une instruction qui traîne n'est pas le même signal qu'une validation qui traîne). Trois cartes au-dessus du tableau, rafraîchies après chaque action individuelle ou en lot. **Export filtré** : `GET .../discrepancies/export.{csv,xlsx}` scopé au filtre courant de l'écran (statut/type/canal/référence, même logique de résolution que `list()` — extraite en `buildWhere()` commun pour que l'export corresponde exactement à ce que l'écran affichait), avec des colonnes centrées sur le workflow (`PRIS_EN_CHARGE_PAR`/`PROPOSE_PAR`/`VALIDE_PAR`) — distinct de l'export non filtré déjà existant sur « Écarts détectés » (toute la campagne, colonnes de détection). **Filtre par canal** : paramètre `category` sur `list()`, résolu comme `ref` (recherche d'abord les `LedgerEntry` de la catégorie, puis filtre les écarts des deux côtés). **Raccourci depuis une alerte** : une alerte `CHANNEL`/`failureRateByCategory` (taux d'échec par canal) affiche un lien « Voir les écarts du canal X » vers `/campaigns/:id?tab=match&subtab=workflow&category=X` — la page lit `searchParams` (tabs contrôlés par `defaultValue`, pas d'état d'URL persistant au-delà du premier rendu) pour ouvrir directement le bon sous-onglet avec le canal pré-filtré, effaçable comme un filtre normal. e2e : nouvelle section 4f (résumé exposé, export filtré cohérent en nombre de lignes avec le filtre statut, filtre par canal). 89/89 (5 nouveaux). Les 9 propositions issues de la recherche web sur les bonnes pratiques de réconciliation sont désormais toutes livrées.

- 2026-09-30 (Traitement des écarts — refonte de la disposition) — L'utilisateur a signalé, en conditions réelles sur `MISSING_INTERNAL`/`MISSING_PARTNER`, que « Proposer un ajustement » n'apparaissait jamais en action de lot ; comportement voulu (FEES/ajustement chiffré reste toujours ligne par ligne, RG-06/07 — cf. entrée du 2026-09-29 « actions en lot ») mais **pas communiqué à l'écran**, et l'inspection a révélé trois défauts de disposition indépendants. (1) Barre de sélection en lot trop peu contrastée (`bg-muted/30`, boutons outline uniformes) : passée à `bg-muted` avec des couleurs dédiées par geste — bleu pour Prendre en charge, vert pour Valider le délai, contour rouge pour Écarter — pour se repérer sans lire les libellés. (2) Cellules vides (`—` sur Transaction/Contrepartie/Montant pour les types sans contrepartie ou sans montant) trop appuyées visuellement, concurrençant l'information utile : passées en `text-muted-foreground/40`. Colonnes Mise à jour et Ancienneté fusionnées (redondantes : la seconde était dérivée de la première) pour desserrer le tableau. (3) Le bouton « Proposer un ajustement » débordait visuellement de sa colonne à l'affichage (`whitespace-nowrap` par défaut de `Button` + colonne `w-44` plus étroite que le conteneur `w-48` du bouton) — largeurs réalignées à `w-48` partout, `whitespace-normal` explicite sur ce bouton, padding de cellule resserré (`px-2` scopé à ce tableau seul, via les sélecteurs `[&_td]:`/`[&_th]:` de Tailwind plutôt qu'en touchant le composant `Table` partagé) pour que la ligne la plus chargée (référence + montant + date des deux côtés + actions) tienne sans scroll horizontal à une largeur d'écran courante. Rappel ajouté dans la barre de lot : « N écart(s) de type Frais dans la sélection : un ajustement financier chiffré se propose ligne par ligne, jamais en lot (RG-06/07) » — affiché seulement quand la sélection contient réellement un FEES en instruction (OPEN/IN_PROGRESS), pas à chaque sélection mixte, pour rester un signal et non du bruit. **Effet de bord découvert pendant la vérification visuelle** : la section garde-fou de `docs/e2e-check.sh` (« pas d'alerte sans données des 2 côtés ») créait une campagne « E2E garde-fou alertes » à chaque exécution sans jamais la supprimer — 26 campagnes de test accumulées en base au fil des lancements répétés de la suite pendant cette session. Ajoutée au bloc NETTOYAGE final ; campagnes orphelines purgées manuellement (vérifié au préalable qu'aucune campagne réelle — Demo Arzeka-PGW, AvePLUS/1/2, FA3/FA4 — n'était concernée). e2e : 89/89 (inchangé, aucune API modifiée), et confirmé que `docs/e2e-check.sh` ne laisse plus de résidu `E2E%` après exécution.

- 2026-10-12 (Identité — reconPAY) — La plateforme reçoit un nom et une marque propres : **reconPAY**. Logo conçu comme deux chevrons qui convergent (bleu = registre interne, vert = registre partenaire, reprenant la convention de couleur déjà utilisée pour les deux côtés LEFT/RIGHT dans l'écran de rapprochement) plutôt qu'une icône fintech générique. Nouveau composant `frontend/components/logo.tsx` (SVG inline, pas d'image externe) remplaçant l'icône `ShieldCheck` de lucide-react utilisée jusque-là comme repère visuel sans identité propre — remplacé dans `app-sidebar.tsx` (marque de la barre latérale) et `app/login/page.tsx` (bloc de connexion). Favicon ajouté via `app/icon.svg` (convention native Next.js App Router, aucun fichier n'existait avant). Libellé « Réconciliation »/« Plateforme de réconciliation » remplacé par « reconPAY » dans la sidebar, la page de connexion et les métadonnées (`app/layout.tsx`, balise `<title>`). Le nom de paquet npm (`reconciliation-frontend`) reste inchangé — identifiant technique interne, non visible, pas de gain à le renommer contre le risque de casser une référence CI/Docker. Le vocabulaire métier (« réconciliation » comme concept, « campagne de réconciliation », etc.) reste tel quel : seul le nom propre de la plateforme change.

- 2026-10-15 (Campagnes — édition des informations de base) — Jusqu'ici une campagne n'était modifiable qu'au niveau de ses règles (`PATCH /campaigns/:id/rules`) : le nom, la catégorie et la période ne pouvaient être posés qu'à la création, sans aucun moyen de les corriger ensuite. Nouveau `PATCH /campaigns/:id` (`UpdateCampaignDto`, `CampaignService.update()`) en PATCH partiel — seuls les champs fournis sont écrits, pour qu'une édition du nom seul ne réinitialise pas la catégorie. Le `type` (Transaction↔Règlement) reste volontairement non modifiable après création : les règles par défaut et les sources déjà déclarées en dépendent, le changer casserait la cohérence de la campagne. Mêmes permissions que la création (ANALYST/SUPERVISOR, §7 — l'ADMIN ne gère pas les campagnes). Front : bouton « Modifier » dans l'en-tête de la page de détail (`EditCampaignDialog`, visible seulement pour ces deux rôles), dialogue préremplissant nom/catégorie/période, `router.refresh()` après sauvegarde. e2e : 93/93 (4 nouveaux — nom mis à jour, type inchangé, PATCH partiel préserve les autres champs, RBAC admin 403).

- 2026-10-22 (Campagnes/Types — retrait de TRANSACTION_PAYMENT) — Sur demande explicite de l'utilisateur, seul `TRANSACTION_SETTLEMENT` (Type 1, Transaction ↔ Règlement) subsiste : `TRANSACTION_PAYMENT` (Type 2, Transaction ↔ Paiement) est retiré. **6 campagnes réelles utilisaient ce type** (AvePLUS2, Aveplus1, FA3, FA4, avePlus fine, Demo Arzeka-PGW — 10 732 lignes de registre, 1 088 écarts, 19 alertes au total) : confirmation explicite demandée avant suppression (AvePLUS2 seule portait 1061 écarts), une alternative sans perte de données (bascule vers Type 1) ayant été proposée et refusée. Migration `remove_transaction_payment_type` (même pattern que `remove_validation_campaign_types` du 2026-09-17 : PostgreSQL ne sait pas retirer une valeur d'enum, le type est recréé et la colonne `Campaign.type` rebasculée). Retirés : le champ de règles `allowPartialCapture` (jamais lu par le moteur de matching, vérifié — purement déclaratif pour ce type), le `case CampaignType.TRANSACTION_PAYMENT` de `defaultRulesFor()` (simplifié en `if` unique, un seul type restant), l'entrée `TRANSACTION_PAYMENT` des `Record` `CAMPAIGN_TYPE_LABEL`/`CAMPAIGN_TYPE_DESC` côté front. Le sélecteur de type dans `CreateCampaignDialog` n'est pas simplifié (il dérive déjà de `Object.keys(CAMPAIGN_TYPE_LABEL)`, fonctionne correctement à une seule option, reste extensible si un futur type est ajouté). e2e : 93/93 (inchangé, le script n'exercait déjà que `TRANSACTION_SETTLEMENT`).

- 2026-11-19 (Audit — filtres) — `GET /audit` accepte `role`, `userId`, `action`, `from`, `to`, `page`, `pageSize` (défaut 30, plafond 200) et renvoie `{ items, total, page, pageSize }` au lieu d'un tableau brut ; `GET /audit/filters` fournit les utilisateurs de la structure et les actions réellement présentes pour alimenter les menus. Le filtre de rôle porte sur le **rôle actuel** de l'auteur (le rôle n'est pas figé dans `AuditLog`) : si un utilisateur change de rôle, ses anciennes actions suivent son nouveau rôle, et les entrées « système » (sans auteur) ne remontent sous aucun rôle. Dates inclusives, bornes interprétées en UTC. Cloisonnement par structure inchangé, accès SUPERVISOR/ADMIN inchangé. Front : composant client `AuditLog` (4 filtres + effacement, pagination, le choix d'un rôle restreint la liste des utilisateurs). Compilation back/front et 22 tests unitaires OK ; **non testé de bout en bout** (pile Docker arrêtée), pas de test e2e ajouté.

- 2026-11-19 (Import — canal vs moyen de paiement) — Clarification métier : le **canal** (`LedgerEntry.category`) est le **support** de paiement (mobile, web, TPE, guichet, USSD…) et le **moyen de paiement** (Orange, Moov, Telecel, Sank, Coris…) est un champ distinct. L'ancien champ `portal` (« Plateforme de paiement », décrit à tort comme mobile/web/USSD) devient `paymentMethod` (« Moyen de paiement ») : migration `ledger_payment_method` (simple `RENAME COLUMN`, données conservées), DTO, import, indicateurs (`volumeByPortal` → `volumeByPaymentMethod`, « Sans moyen de paiement »), panneau Pilotage, écran de mapping d'import, e2e. Les commentaires qui décrivaient le canal comme « Orange, Moov… » sont corrigés. Heuristique d'import (`guessMapping`) : canal ← `channel|canal|category|categorie|platform_type|support|device|ussd` ; moyen de paiement ← `payment_method|paymentmethod|moyen|mode_paiement|wallet|third_party_module` (noms issus des vraies sources). **Données existantes non migrées** : les campagnes dont la colonne « Canal » a été mappée sur Orange/Moov (ex. `third_party_module`) gardent ces valeurs dans `category` jusqu'à un nouveau mapping et ré-import. 25 tests unitaires (3 nouveaux sur `guessMapping`).

- 2026-12-15 (Écarts — arbitrage des escaladés & attribution) — Un écart `ESCALATED` était une impasse : l'écran masquait toute action et le backend n'avait aucune route de reprise (idem pour l'escalade auto RG-09). Nouveau `POST :id/reopen` (SUPERVISOR seul, audité `DISCREPANCY_REOPEN_ESCALATED`) : l'écart repasse `IN_PROGRESS` et est attribué au superviseur. Règle d'attribution appliquée à l'API **et** à l'écran (actions en lot comprises) : un écart `IN_PROGRESS` ne se traite que par son attributaire, le SUPERVISOR gardant un droit de reprise (sinon un analyste absent bloquerait l'écart) ; l'analyste voit « Pris en charge par {nom} » (`assignedToName` ajouté à la liste et aux exports). Corrige le cas d'un analyste qui, après avoir escaladé, pouvait défaire l'arbitrage du superviseur.

- 2026-12-15 (UI — toasts) — Tous les messages d'action (succès, erreur, info) passent par des toasts centrés en haut de l'écran (`lib/toast.ts` + `components/ui/toaster.tsx`, sans dépendance). Plusieurs échecs auparavant silencieux (validation d'un chargement, action sur alerte, lancement de rapprochement, appariement manuel) affichent désormais une erreur. Le message « JSON invalide » des éditeurs de règles reste en ligne : il suit la frappe, ce n'est pas le résultat d'une action.

- 2026-12-15 (Comptes — mot de passe temporaire & première connexion) — L'ADMIN ne saisit plus de mot de passe : `AdminService.createUser` génère un mot de passe temporaire (CSPRNG, sans caractères ambigus), l'envoie par email et pose `User.mustChangePassword` (migration `user_must_change_password`). `PasswordChangeGuard` (après `JwtAuthGuard`) répond 403 `PASSWORD_CHANGE_REQUIRED` partout sauf `auth/change-password`, `auth/me` et `auth/logout` (`@AllowPendingPasswordChange`) ; le front redirige vers `/change-password`. `JwtStrategy` relit le compte à chaque requête : une désactivation ou une réinitialisation prend effet immédiatement, sans attendre l'expiration du jeton (coût : une lecture par requête). Si l'email échoue, le compte est créé quand même (`emailSent:false`) et l'ADMIN peut « Renvoyer l'accès » (`POST admin/users/:id/reset-access`, interdit sur son propre compte). `MailService` ignore les domaines réservés (`.test`, `.invalid`…) pour que l'e2e n'envoie rien via le relais SMTP réel.

- 2026-12-15 (Rapprochement — fusion des onglets d'écarts + historique des appariements manuels) — « Écarts détectés » doublait « Traitement des écarts » (qui couvre déjà type, explication du moteur et workflow) : `MatchManager` est supprimé, il reste deux sous-onglets (Traitement des écarts, Appariement manuel). L'export filtré du workflow reprend les colonnes de détection (dates, canal, contrepartie). Onglet « Appariement manuel » : liste « Appariements effectués » (`GET match/manual-history` — date, références, montants, auteur), rechargée après chaque appariement. L'auteur vient de `MatchRun.triggeredBy`. Un appariement défait (`unmatch`) disparaît de la liste puisque son `MatchResult` est supprimé.

- 2026-12-15 (Tests — helper e2e) — Douze échecs apparents en section 4g venaient du script, pas de l'application : `${4:-{\}}` produit `{\}` en bash 3.2 (celui de macOS), donc un corps JSON invalide et une escalade de test refusée. Helper `post` réécrit avec une variable locale. e2e : 138/138 (nouvelle section 4h, historique des appariements manuels ; section 10b, mot de passe temporaire).

- 2026-12-23 (Infra — PostgreSQL dans le compose, démarrage en une commande) — Pour redéployer le projet sur une autre machine sans préparation, PostgreSQL devient un service du compose (`postgres:16`, volume `postgres_data`) au lieu du conteneur de l'hôte joint par `host.docker.internal`. Le backend attend `service_healthy`, ce qui supprime aussi l'aléa de démarrage décrit le 2026-09-28. `DATABASE_URL` reste une surcharge facultative : la machine de développement garde son Postgres externe sans rien changer. Le port hôte (5433) n'est publié que sur 127.0.0.1. **Image Debian et non Alpine** : sur Docker Desktop macOS, l'initialisation de `postgres:16-alpine` dépassait 4 minutes et la vérification de santé abandonnait avant (31 s en Debian) ; `start_period` 30 s et 20 essais couvrent une machine plus lente. **Seed** : service ponctuel construit sur l'étape `build` du Dockerfile (ts-node n'est pas dans l'image d'exécution), lancé quand le backend est sain, avec `SEED_ONLY_IF_EMPTY=true`. Le seed réécrit règles, rôles et noms (les `update:` des upsert) : le lancer à chaque démarrage aurait écrasé les réglages d'une base utilisée, il ne tourne donc que si aucun utilisateur n'existe. Désactivé en production (profil jamais activé dans `docker-compose.prod.yml`) : il crée des comptes au mot de passe public. `infra/start.sh` crée `.env` depuis `.env.example` avec `POSTGRES_PASSWORD` et `JWT_SECRET` aléatoires (`openssl rand`), sans jamais écraser un `.env` existant, puis lance `up -d --build` et attend le seed et le frontend sain. Validé sur une copie sans `.env` (projet Compose distinct) : 6 conteneurs sains, 19 tables, 23 migrations, 3 comptes, connexion à 200 ; un redémarrage conserve règles et noms modifiés ; sauvegarde et restauration de `DEPLOYMENT.md` sans erreur. Sur la base réelle, le seed s'ignore et les règles restent identiques.

## 12. Perspectives d'évolution (hors périmètre v1)

L'apprentissage automatique est une **perspective**, pas une fonctionnalité de la v1 :

- **Détection d'anomalies par ML** : compléter le moteur de seuils par des modèles
  (séries temporelles pour les incidents canal, détection non supervisée type
  Isolation Forest pour les profils marchands atypiques) capables de repérer des
  dérives qu'aucun seuil fixe ne capture.
- **Suggestions de rapprochement apprenantes** : apprendre des appariements manuels
  confirmés pour améliorer le score des suggestions par similarité.
- ~~**Seuils adaptatifs**~~ — **livré le 2026-09-21** : les seuils se calibrent sur
  l'historique des indicateurs (médiane ± k·MAD), au choix règle par règle. Reste
  en perspective la part « qualifications » (RG-12) : ajuster la sensibilité à
  partir du taux de faux positifs constaté sur chaque règle.

Toute évolution restera soumise au principe fondamental (§1.3) : le système propose,
l'humain décide — aucune action corrective automatique.

---

## 13. Glossaire métier

- **Réconciliation** : rapprochement entre transactions internes et règlements partenaires.
- **Écart (discrepancy)** : transaction sans contrepartie ou avec divergence.
- **Règlement (settlement)** : reversement par un partenaire après compensation.
- **Capture** : confirmation d'une transaction autorisée → débit effectif.
- **Compensation** : transfert de fonds entre banques (via switch GIM-UEMOA).
- **TPE** : Terminal de Paiement Électronique.
- **MID / TID** : Merchant ID / Terminal ID.
- **MCC** : Merchant Category Code.
- **Chargeback** : contestation d'un paiement par le client.
- **Faux positif** : alerte qui, après investigation humaine, ne révèle aucun problème réel.
- **Indicateur (KPI)** : valeur de pilotage calculée sur le registre (taux de rapprochement, taux d'échec par canal, latence…).
- **Règle de seuil** : condition paramétrable (métrique, opérateur, seuil, criticité) qui déclenche une alerte.
