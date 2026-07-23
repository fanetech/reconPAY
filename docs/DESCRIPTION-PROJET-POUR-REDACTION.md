# Description exhaustive du projet — à usage de rédaction de document (mémoire M2)

> Ce document est une base factuelle complète du projet, destinée à être fournie
> à une IA pour générer un mémoire/rapport de soutenance. Il décrit ce qui a été
> **réellement construit et vérifié**, pas une intention. Toutes les informations
> proviennent du code source, du schéma de base de données, de l'historique Git
> et des tests exécutés au cours du développement.

---

## 1. Identité du projet

**Titre** : Conception et mise en œuvre d'une plateforme intelligente de
réconciliation automatique des transactions de paiement.

**Domaine** : fintech / paiement électronique, zone UEMOA (Afrique de l'Ouest).

**Nature du travail** : projet de fin d'études (Master 2), développé seul,
sur plusieurs semaines, avec une progression en jalons verticaux (chaque
jalon traverse toutes les couches — base de données, backend, frontend — et
produit un résultat démontrable de bout en bout).

**Volume du code** (au moment de la rédaction) :
- Backend : ~5 840 lignes TypeScript (NestJS).
- Frontend : ~5 750 lignes TypeScript/TSX (Next.js).
- Schéma de base de données : 461 lignes Prisma, 13 migrations appliquées.
- 54 commits Git, historique complet conservé (Conventional Commits).

---

## 2. Problème métier et principe fondamental

### 2.1. Le problème

Une structure financière (fintech, agrégateur de paiement) reçoit des
transactions par plusieurs canaux (TPE, mobile money — Orange Money, Moov
Money, SankMoney —, e-commerce, virement bancaire, carte de crédit). Chaque
partenaire de paiement envoie ensuite un fichier de règlement (ce qu'il
reconnaît avoir traité et va reverser). Il faut vérifier, pour un volume de
plus de 20 000 transactions par jour (dimensionné pour 50 000/jour), que
chaque transaction interne a bien une contrepartie chez le partenaire, avec
le bon montant et dans un délai raisonnable — et identifier les écarts
(transaction non reconnue, montant différent, retard, doublon).

En parallèle, les versements réels (l'argent qui arrive effectivement sur le
compte bancaire de la structure) se font souvent **en plusieurs tranches
étalées dans le temps**, et non en un seul virement correspondant exactement
au montant dû — il faut donc aussi suivre ce processus de recouvrement
indépendamment du rapprochement transactionnel.

### 2.2. Le principe fondamental (non négociable)

> **Le système détecte et propose, l'humain décide et valide.**

Le moteur d'alertes et de détection ne déclenche **jamais** d'action
corrective automatique sur les transactions, les règlements ou les
versements. Il se limite à alerter et à qualifier des écarts. Tout ajustement
financier passe par une validation humaine, avec séparation des tâches
(celui qui traite un écart n'est pas celui qui le valide). C'est une
exigence à la fois réglementaire et de sécurité dans le domaine du paiement.

Ce principe a structuré des choix techniques concrets :
- Le moteur d'alertes ne fait que créer des enregistrements `Alert` avec un
  statut `OPEN` — aucune méthode du code ne modifie une transaction ou un
  règlement suite à une alerte.
- Le workflow de traitement d'un écart impose qu'un analyste qui a résolu un
  écart avec ajustement financier ne peut pas être celui qui le valide (RG-07,
  vérifié par du code dédié dans le service de traitement des écarts).
- Toute action sensible est journalisée dans une piste d'audit append-only
  (jamais modifiée ni supprimée).

---

## 3. Périmètre fonctionnel réellement implémenté

Le projet est organisé autour du concept de **campagne** : une campagne est
l'unité de travail dans laquelle tout se produit (sources de données, imports,
registre normalisé, exécutions de rapprochement, écarts, alertes, versements).
Une structure (organisation) peut créer plusieurs campagnes.

### 3.1. Multi-structures (multi-tenancy)

Chaque structure s'inscrit publiquement (formulaire d'inscription →
création de l'organisation + son créateur en rôle ADMIN + jeu de règles par
défaut → connexion immédiate). L'ADMIN crée ensuite les comptes SUPERVISOR et
ANALYST de sa structure. Toutes les données (utilisateurs, campagnes, règles,
audit) sont cloisonnées par `organizationId` : un garde d'accès
(`CampaignOwnershipGuard`) vérifie sur chaque route qu'une campagne demandée
appartient bien à la structure de l'utilisateur connecté (sinon 404, pas de
fuite d'information). Ce cloisonnement croisé complet a été vérifié par des
tests automatisés (isolation totale entre deux structures créées
séparément).

### 3.2. Authentification et RBAC (contrôle d'accès par rôle)

- Authentification par JWT signé (durée 8h), stocké en cookie **HttpOnly**
  (jamais en localStorage côté frontend — choix de sécurité explicite contre
  le vol de session par script malveillant).
- Mots de passe hashés avec **argon2** (plus robuste que bcrypt).
- Trois rôles : **ANALYST**, **SUPERVISOR**, **ADMIN**, avec une matrice de
  permissions stricte appliquée par des gardes NestJS (`@Roles(...)` +
  `RolesGuard` global) :

| Fonction | ANALYST | SUPERVISOR | ADMIN |
|---|:---:|:---:|:---:|
| Consulter tableau de bord | ✅ | ✅ | ✅ |
| Consulter résultats réconciliation | ✅ | ✅ | ✅ |
| Qualifier/traiter un écart | ✅ | ✅ | ❌ |
| Valider un ajustement financier | ❌ | ✅ | ❌ |
| Escalader un écart/une alerte | ✅ | ✅ | ❌ |
| Saisir un versement partenaire | ✅ | ✅ | ❌ |
| Générer rapports standards | ✅ | ✅ | ✅ |
| Générer rapports réglementaires | ❌ | ✅ | ✅ |
| Consulter piste d'audit | ❌ | ✅ | ✅ |
| Gérer utilisateurs/rôles | ❌ | ❌ | ✅ |
| Paramétrer règles/seuils | ❌ | ❌ | ✅ |
| Configurer/modifier/supprimer connecteurs | ❌ | ❌ | ✅ |

### 3.3. Ingestion multi-sources, multi-formats

Chaque campagne peut recevoir des données de **plusieurs sources
simultanément**, des deux côtés (LEFT = transactions internes/plateforme,
RIGHT = règlements/paiements partenaires). Ceci a été explicitement conçu et
vérifié pour couvrir le cas réel où plusieurs partenaires (Orange, Moov,
SankMoney, carte de crédit, virement) envoient chacun leurs propres fichiers
dans des formats de colonnes complètement différents, et où la plateforme
elle-même peut avoir plusieurs systèmes de paiement internes (web, mobile...).

Types de source supportés :
- **CSV / Excel** : upload de fichier, avec un parseur robuste gérant
  différents séparateurs, formats de date multiples, et formats de montant.
- **SQL externe** : connexion en lecture seule à une base tierce (seules les
  requêtes `SELECT` sont autorisées, vérifié par validation de la requête
  avant exécution).
- **API externe** : appel HTTP générique (méthode GET/POST configurable,
  authentification par en-tête/clé API, extraction du tableau de données via
  un chemin JSON configurable, ex. `data.items`).

Pour chaque source, un **mapping de colonnes** associe les colonnes du
fichier/de la réponse aux champs du canevas pivot (référence, montant, date
de valeur, canal, contrepartie...). Une heuristique devine automatiquement ce
mapping ; il reste entièrement modifiable par l'utilisateur, y compris après
un premier chargement, sans avoir à réuploader le fichier (le service
conserve les données brutes pour permettre un re-mapping).

**Auto-import planifié** : une source SQL ou API peut être configurée pour se
resynchroniser automatiquement à intervalle régulier (cron interne,
vérification toutes les minutes), avec une **fenêtre de dates glissante**
précise à la minute (calcul en timestamps ISO 8601 complets, pas seulement
en date) injectée dans la requête, et une option de validation automatique
si le lot importé ne contient aucune erreur.

**Idempotence de l'ingestion** (exigence explicite du cahier des charges,
ENF-08/RG-08) : toute référence déjà chargée pour une source donnée est
détectée et exclue lors d'un nouvel import (que ce soit un re-upload manuel,
un cycle d'auto-import qui revoit une fenêtre de dates se chevauchant, ou une
correction de mapping) — le rapport de chargement expose explicitement le
nombre de doublons ignorés à l'utilisateur.

### 3.4. Le canevas pivot (LedgerEntry)

Toutes les données ingérées, quelle que soit leur source d'origine et leur
format, sont normalisées vers un modèle pivot unique : `LedgerEntry`. Chaque
ligne porte un côté (`LEFT`/`RIGHT`), une référence externe, une clé de
rapprochement normalisée (calculée selon les règles de la campagne —
préfixes à retirer, colonnes de clé spécifiques...), un montant en entier
(FCFA, jamais de décimales, type `BigInt`), une date de valeur, un canal
(catégorie), une contrepartie, et un statut de cycle de vie
(`STAGED → LOADED → MATCHED/UNMATCHED/DISCREPANCY`).

Le chargement passe toujours par une étape de **staging** (zone de transit,
`ImportBatch`) avant validation définitive (`commit`) — permettant de
prévisualiser et corriger avant que les données n'entrent réellement dans le
registre actif de la campagne.

### 3.5. Moteur de rapprochement déterministe

Le moteur de matching applique un algorithme en cascade, entièrement
paramétrable par campagne (pas de règle en dur dans le code, conformément à
l'exigence ENF-15) :
1. Recherche de la contrepartie par référence/clé de rapprochement exacte.
2. Tolérance de montant configurable (montant exact, ou tolérance
   pourcentage/valeur fixe — pour absorber des frais de commission connus
   sans les traiter comme une anomalie, RG-02).
3. Fenêtre de date configurable (en jours calendaires ou jours ouvrés).
4. Classification des écarts non résolus par type : `TIMING` (hors fenêtre
   de date), `FEES` (écart de montant), `MISSING_INTERNAL` (règlement sans
   transaction correspondante), `MISSING_PARTNER` (transaction sans
   règlement), `DUPLICATE` (plusieurs contreparties possibles pour la même
   clé).

**Trois modes d'exécution** : `GLOBAL` (toute la campagne), `BATCH` (un
périmètre restreint — un canal, une période), `MANUAL` (résultat d'un
appariement manuel un-à-un). Un point de conception notable : relancer un
rapprochement sur un périmètre restreint réinitialise **l'intégralité** de la
campagne (tout repasse en `LOADED`) puis n'apparie que les lignes du
périmètre choisi — ce comportement a été délibérément choisi (et non
l'inverse, qui aurait laissé des résidus d'un ancien calcul) suite à un
retour utilisateur explicite en cours de développement.

Chaque exécution est traçable (`MatchRun`) : mode, règles utilisées au
moment du run (snapshot JSON), nombre d'appariés/écarts, taux de
rapprochement automatique, qui a déclenché l'exécution, horodatage.

**Suggestions de rapprochement par similarité** : pour les lignes non
appariées automatiquement, un algorithme déterministe (similarité de
Levenshtein sur les références + proximité de montant) propose des
candidats de rapprochement manuel, sans jamais les appliquer seul — c'est
une aide, la validation reste humaine (`ManualMatch`, un-à-un).

**Export** des résultats et écarts en CSV et Excel, avec restriction de rôle
sur les rapports réglementaires.

### 3.6. Workflow de traitement des écarts et séparation des tâches

Un écart identifié suit un cycle de statuts : `OPEN → IN_PROGRESS →
RESOLVED/TO_ADJUST/DISCARDED/ESCALATED`. Règles imposées par le code (pas
seulement documentées) :
- Un ajustement financier doit être validé par un SUPERVISOR avant clôture
  (RG-06).
- La personne qui a résolu/proposé l'ajustement ne peut pas être celle qui
  le valide (RG-07, séparation des tâches vérifiée en base de code).
- Un écart non traité au-delà d'un délai configurable est escaladé
  automatiquement vers un superviseur (job planifié, RG-09) — noter que
  c'est une escalade de **visibilité**, pas une action corrective sur les
  données financières, donc cohérent avec RG-10.
- Toute action sur un écart est horodatée, attribuée à un utilisateur, et
  journalisée dans la piste d'audit (RG-08).

### 3.7. Moteur d'indicateurs de pilotage

Calcule en continu des KPI par campagne : taux de rapprochement automatique,
volumes et taux d'échec par canal, latence moyenne entre les deux côtés des
paires rapprochées, nombre d'écarts ouverts, délai moyen de traitement. Les
agrégats sont calculés par requêtes SQL directes (via Prisma `$queryRaw`,
avec des `FILTER`/`GROUP BY` pour ventiler par canal), mis en cache Redis
(TTL 60 secondes) pour respecter l'exigence de rafraîchissement ≤ 1 minute
sans recalcul permanent, avec un recalcul planifié (cron) et à la demande.
Un point de correction notable en cours de développement : les indicateurs
ne comptent que les lignes réellement **traitées** par un rapprochement
(`MATCHED`/`DISCREPANCY`/`UNMATCHED`), pas les lignes encore en attente
(`LOADED`) — un bug initial les incluait à tort, produisant des montants
incohérents après un rapprochement partiel par canal, corrigé et vérifié.

### 3.8. Moteur d'alertes par règles et seuils (système déterministe et explicable)

Contrairement à une approche par apprentissage automatique, le moteur
d'alertes est **entièrement déterministe et explicable** : chaque règle est
un triplet (métrique, opérateur de comparaison, seuil) associé à un niveau de
criticité (INFO/WARNING/CRITICAL) et une fenêtre de persistance optionnelle
(la condition doit rester vraie pendant N minutes avant de déclencher, pour
éviter le bruit sur des pics transitoires). Les règles sont stockées en base
(`RuleConfig`, clé `alerting.rules`), **paramétrables sans modification du
code** (ENF-15), éditables uniquement par l'ADMIN.

Métriques couvertes : taux de rapprochement automatique, taux d'échec par
canal, nombre d'écarts ouverts, latence moyenne, et — ajout ultérieur —
**retard de versement partenaire** (voir §3.9).

Chaque alerte générée porte un contexte JSON explicite (valeur observée,
opérateur, seuil, explication textuelle en français prête à l'affichage) —
condition explicite du cahier des charges ("chaque alerte cite la valeur
observée, l'opérateur et le seuil qui l'ont déclenchée").

**Cycle de vie d'une alerte** : `OPEN → CONFIRMED/FALSE_POSITIVE/WATCHING/
ESCALATED/RESOLVED`. La qualification d'une alerte comme faux positif ou
confirmée est prévue pour guider, à terme, l'ajustement des seuils (RG-12) —
un humain reste toujours dans la boucle, jamais d'ajustement automatique des
seuils par le système lui-même.

**Idempotence de l'évaluation** : le moteur tourne en tâche planifiée
(toutes les 10 minutes) et remplace uniquement les alertes encore `OPEN`
(recalcul propre) — les alertes déjà qualifiées par un humain sont
préservées, jamais recréées en double.

### 3.9. Suivi des versements partenaires (paiement échelonné)

Fonctionnalité ajoutée en cours de développement pour répondre à un besoin
métier réel : un partenaire de paiement règle rarement son dû en un seul
virement, mais en plusieurs tranches étalées dans le temps.

- Le "dû" est un **solde courant par partenaire** (une source de données
  côté RIGHT = un partenaire), qui s'accumule uniquement sur les lignes
  **déjà reconnues** par le rapprochement (statut `MATCHED`, ou
  `DISCREPANCY` seulement si le type d'écart est `FEES` — un écart de frais
  reste malgré tout une reconnaissance du partenaire).
- Chaque **versement réellement reçu** sur le compte bancaire est saisi
  manuellement (montant, date, canal couvert, référence bancaire optionnelle,
  commentaire) — jamais déduit ou généré automatiquement.
- Le **reste à recevoir** se calcule automatiquement (dû cumulé − somme des
  versements). Le **retard en jours** est déterminé de façon déterministe et
  explicable : parmi les lignes reconnues triées par date, on identifie la
  première dont le cumul (somme glissante) dépasse le total déjà versé — "la
  plus ancienne ligne non encore couverte" — sans nécessiter de mécanisme
  d'allocation ligne par ligne persistant (choix délibéré de simplicité).
- **Ventilation par canal** (ajout ultérieur suite à un besoin exprimé) :
  une même source de règlement peut mélanger plusieurs canaux (ex. une
  source "Orange Money" contenant à la fois de l'e-commerce et du mobile
  money) ; l'écran affiche désormais des totaux globaux de campagne (dû,
  versé, reste, tous partenaires confondus) et un tableau détaillé par
  canal ; la saisie d'un versement impose à l'utilisateur de choisir
  explicitement quel canal ce versement couvre (pas de répartition
  automatique/prorata, choix assumé pour rester traçable et vérifiable).
- Une nouvelle métrique d'alerte (`partnerOutstandingDays`) réutilise
  intégralement le moteur d'alertes existant : dépassement d'un seuil de
  jours de retard configurable (7 jours = avertissement, 15 jours =
  critique par défaut), scope dédié `SOURCE` de l'énumération d'alerte.

### 3.10. Notifications email sur alertes, routées par rôle et criticité

Ajout ultérieur : quand une alerte WARNING ou CRITICAL est créée, un email
est envoyé automatiquement aux destinataires pertinents de la structure,
selon un routage par criticité s'appuyant sur les rôles existants (pas de
nouvelle hiérarchie managériale) :
- INFO → aucun email (évite le bruit).
- WARNING → tous les analystes et superviseurs actifs de la structure.
- CRITICAL → + tous les administrateurs.

Un **rappel périodique** est envoyé tant que l'alerte reste ouverte et non
qualifiée, avec un délai configurable (24h par défaut) — également une clé
`RuleConfig`, éditable sans code. Un point technique notable a dû être
résolu : le moteur d'alertes existant supprime et recrée toutes les alertes
ouvertes à chaque cycle d'évaluation (même sans changement de la condition
sous-jacente), ce qui aurait spammé un email toutes les 10 minutes sans
précaution particulière — résolu par une déduplication dans Redis basée sur
une **clé stable** (portée + cible + métrique, pas l'identifiant technique
de l'alerte qui change à chaque recréation), avec expiration égale au délai
de rappel configuré.

L'envoi utilise SMTP (bibliothèque nodemailer), configuré exclusivement par
variables d'environnement (jamais de secret en dur). Le service se dégrade
sans erreur si aucun serveur SMTP n'est configuré (log d'avertissement,
aucune exception propagée) — la notification est un canal secondaire, son
échec ne doit jamais interrompre la détection d'alertes elle-même. Testé en
développement avec un serveur SMTP de capture local (Maildev, sans envoi
réel), le vrai serveur SMTP restant à renseigner en production.

### 3.11. Tableau de bord et rapports

Tableau de bord temps quasi-réel (rafraîchissement ≤ 1 minute, cache Redis) :
volumes par canal, taux de rapprochement, écarts ouverts, alertes actives,
santé des canaux. Graphiques avec la bibliothèque Recharts.

Rapports : quotidien de réconciliation (PDF via pdfmake, Excel via exceljs),
mensuel de synthèse, réglementaire (restriction de rôle SUPERVISOR/ADMIN,
distinct des rapports standards accessibles à tous les rôles).

### 3.12. Piste d'audit

Journal append-only (jamais modifié, jamais supprimé) de toute action
sensible : qui, quoi (action + type/identifiant d'entité concernée), quand,
et détails contextuels en JSON. Alimenté automatiquement par un intercepteur
global NestJS couplé à un décorateur `@Audit(action, entityType)` posé sur
les endpoints de mutation sensibles — pas un log de tout, seulement des
actions à valeur d'audit. Consultable uniquement par SUPERVISOR/ADMIN.

### 3.13. Module d'administration

Réservé à l'ADMIN : gestion des utilisateurs de sa structure (création,
modification, désactivation — jamais de suppression physique, pour préserver
l'intégrité de la piste d'audit historique), édition des règles paramétrables
(règles de rapprochement par défaut par type de campagne, règles d'alerte,
configuration des notifications), consultation en lecture des sources
externes configurées.

---

## 4. Architecture technique

### 4.1. Stack

| Couche | Technologie |
|---|---|
| Frontend | Next.js 14 (App Router), TypeScript strict, Tailwind CSS, shadcn/ui (Radix), Recharts |
| Backend | NestJS, TypeScript strict, class-validator/class-transformer pour les DTOs |
| ORM | Prisma (13 migrations, schéma déclaratif) |
| Base de données | PostgreSQL 16 |
| Cache/temps réel | Redis 7 |
| Authentification | JWT (Passport), cookies HttpOnly, hash argon2 |
| Conteneurisation | Docker + docker-compose (build multi-stage) |
| Email | nodemailer + SMTP configurable (Maildev en développement) |
| Rapports | pdfmake (PDF), exceljs (Excel) |

Node.js 20 LTS ciblé pour les images de production ; TypeScript strict des
deux côtés (`strict: true`, aucun usage de `any`).

### 4.2. Structure du monorepo

```
project/
├── backend/                # API NestJS
│   ├── src/modules/
│   │   ├── campaign/       # campagnes, sources, import, matching, versements
│   │   ├── indicators/     # moteur d'indicateurs
│   │   ├── alerting/       # moteur d'alertes par règles/seuils
│   │   ├── notifications/  # envoi email, routage par rôle/criticité
│   │   ├── dashboard/      # pilotage global
│   │   ├── reports/        # rapports PDF/Excel
│   │   ├── admin/          # utilisateurs, règles, connecteurs
│   │   ├── auth/           # authentification, RBAC
│   │   ├── health/         # health-checks
│   │   └── audit/          # piste d'audit
│   └── prisma/schema.prisma, migrations/
├── frontend/                # Console Next.js
│   ├── app/                 # login, register, campaigns/[id], alerts, admin, audit, dashboard
│   └── components/campaign/ # panneaux par onglet (Sources, Rapprochement, Versements, Pilotage, Alertes, Règles)
├── infra/                   # docker-compose, .env.example
├── demo-api-source/          # mini-serveur Node autonome (démo de source API externe)
└── docs/                     # documentation de conception, script e2e
```

### 4.3. Sécurité et conformité aux exigences non fonctionnelles

- Aucun secret en dur : tout passe par variables d'environnement
  (`@nestjs/config`), y compris SMTP, JWT, connexions base de données.
- Auth en cookies HttpOnly exclusivement (jamais localStorage côté client).
- TLS attendu en transit (déploiement derrière un reverse proxy en
  production) ; montants stockés en entiers pour éviter tout problème
  d'arrondi sur les FCFA.
- Ingestion et réconciliation idempotentes (vérifié par des tests dédiés).
- Déploiement on-premise, entièrement conteneurisé (souveraineté des
  données — pas de dépendance à un service cloud propriétaire).
- UI en français, code et commentaires techniques en anglais.

### 4.4. Choix d'architecture notables et leur justification

- **Modèle pivot unique (LedgerEntry)** plutôt que des tables séparées par
  type de source : permet au moteur de rapprochement de fonctionner de
  façon totalement agnostique du nombre et du format des sources d'origine
  — vérifié en pratique avec un scénario à 5 sources de formats de colonnes
  entièrement différents rapprochées en un seul passage.
- **Staging avant commit** : permet de prévisualiser, corriger le mapping,
  et ne pousser dans le registre actif que des données validées.
- **Règles en JSON paramétrable (RuleConfig / Campaign.rules)**, jamais en
  dur dans le code : répond directement à l'exigence ENF-15 et permet à un
  administrateur d'ajuster le comportement du système sans intervention
  d'un développeur.
- **Système déterministe plutôt que machine learning** pour la détection
  d'anomalies : un premier prototype utilisait un service Python/FastAPI
  avec détection de séries temporelles et Isolation Forest ; il a été
  **retiré** au profit du moteur de règles/seuils actuel, jugé plus
  conforme au principe "simple et interprétable" recherché pour ce
  contexte réglementaire (traçabilité, explicabilité de chaque décision).
  L'apprentissage automatique reste documenté comme perspective d'évolution
  possible (détection de dérives non couvertes par des seuils fixes,
  seuils adaptatifs à partir de l'historique des qualifications), mais
  hors périmètre de la version actuelle.
- **Multi-tenant dès la conception** plutôt qu'ajouté après coup : chaque
  entité métier porte un `organizationId` (directement ou via relation), et
  un garde d'autorisation générique s'applique systématiquement.

---

## 5. Démarche de développement

Le projet a été construit par **incréments verticaux testés** : chaque
fonctionnalité passe par un cycle systématique — modification du schéma si
nécessaire (migration Prisma manuelle et documentée), implémentation
backend, vérification de type stricte, implémentation frontend, vérification
de type stricte, reconstruction des conteneurs Docker, **test end-to-end
réel** (scénarios reproduits via appels API directs, avec création de
données de test, exécution du scénario, vérification en base de données, et
nettoyage systématique des données de test), extension du script de
régression automatisé, exécution de la suite complète de tests avant tout
commit.

**Script de régression** (`docs/e2e-check.sh`) : suite de vérifications
bash/curl couvrant la totalité du parcours fonctionnel — santé des services,
authentification et RBAC, création de campagne et règles, import CSV
staging/commit, rapprochement (idempotence incluse), suggestions par
similarité, indicateurs et alertes par seuils (avec vérification RG-10/11/12),
audit, tableau de bord, versements partenaires (solde, alerte de retard,
RBAC), isolation multi-structures. La suite est passée de 31 vérifications au
début de cette phase de travail à 37, chaque nouvelle fonctionnalité ayant
ajouté ses propres vérifications sans jamais faire régresser les
précédentes.

**Approche de correction de bugs** : plusieurs défauts réels ont été
découverts et corrigés en cours de route, chacun avec un test de
non-régression associé :
- Un bug d'idempotence des imports (une ligne déjà chargée était réinsérée
  en double à chaque nouveau cycle d'import au lieu d'être ignorée),
  découvert lors d'un test manuel de l'auto-import planifié, corrigé au
  niveau du service d'import.
- Une imprécision de la fenêtre de dates glissante de l'auto-import (calcul
  tronqué au jour, pas à la minute — une fenêtre configurée à 60 minutes
  couvrait en réalité toute la journée en cours), corrigée en passant à des
  timestamps ISO complets.
- Une incohérence des indicateurs de pilotage après un rapprochement partiel
  par canal (montants et tableau par canal comptant des lignes non encore
  traitées), corrigée en restreignant le périmètre de calcul aux lignes
  réellement traitées.

---

## 6. État d'avancement (jalons)

Tous les jalons initialement planifiés (J0 à J5 : socle technique,
ingestion, réconciliation déterministe, écarts et RBAC, indicateurs et
alertes, tableau de bord et déploiement) sont **terminés**. Le projet a
ensuite connu une **refonte majeure** vers le modèle par campagnes
(architecture multi-sources généralisée décrite ci-dessus), livrée en
plusieurs lots successifs, puis un **recentrage du périmètre** retirant le
service de détection par apprentissage automatique au profit du moteur de
règles/seuils déterministe actuel — décision documentée et assumée comme
un choix de conformité au principe d'explicabilité recherché, pas un
abandon technique.

Les fonctionnalités les plus récentes (suivi des versements partenaires,
notifications email, ventilation par canal) ont été ajoutées après cette
refonte, en réponse à des besoins métier exprimés en cours de
développement, chacune suivant la même discipline de conception (clarification
du besoin avant implémentation), implémentation, test réel, régression
complète, commit.

---

## 7. Perspectives d'évolution (hors périmètre de la version actuelle)

Documentées comme axes futurs, non implémentées à ce stade :
- Détection d'anomalies par apprentissage automatique en complément (pas en
  remplacement) du moteur de seuils, pour repérer des dérives qu'aucun
  seuil fixe ne capture.
- Suggestions de rapprochement apprenantes (affiner le score de similarité à
  partir des appariements manuels confirmés par les utilisateurs).
- Seuils d'alerte adaptatifs, calibrés automatiquement à partir de
  l'historique des indicateurs et des qualifications d'alertes passées.
- Canal SMS pour les notifications (nécessite le choix d'un fournisseur
  tiers payant, non retenu à ce stade).

Toute évolution future resterait soumise au principe fondamental : le
système propose, l'humain décide — aucune action corrective automatique.

---

## 8. Glossaire métier (pour cohérence terminologique dans la rédaction)

- **Réconciliation / rapprochement** : mise en correspondance entre
  transactions internes et règlements partenaires.
- **Écart (discrepancy)** : transaction sans contrepartie ou avec
  divergence de montant/date.
- **Règlement (settlement)** : reversement par un partenaire après
  compensation.
- **Versement** : montant réellement reçu sur le compte bancaire (peut être
  une fraction du règlement total dû, réglé en plusieurs tranches).
- **Canal** : origine/type de transaction (TPE, mobile money, e-commerce,
  virement, carte).
- **Indicateur (KPI)** : valeur de pilotage calculée sur le registre.
- **Règle de seuil** : condition paramétrable (métrique, opérateur, valeur)
  qui déclenche une alerte.
- **Faux positif** : alerte qui, après investigation humaine, ne révèle
  aucun problème réel.
- **Canevas / registre** : le modèle pivot normalisé (LedgerEntry) dans
  lequel toutes les données sources convergent quel que soit leur format
  d'origine.

---

## 9. Instructions pour l'IA de rédaction

Ce document décrit un système **réellement construit et testé**, pas un
plan théorique — chaque affirmation ci-dessus correspond à du code existant
et vérifié (tests end-to-end réels, pas seulement des tests unitaires
isolés). Pour la rédaction du mémoire :
- Distinguer clairement ce qui est livré (§3) de ce qui est perspective
  (§7) — ne jamais présenter une perspective comme une fonctionnalité
  existante.
- Le principe RG-10 (aucune action corrective automatique) est le fil
  rouge conceptuel du projet ; il mérite d'être rappelé à chaque section
  fonctionnelle où il s'applique (rapprochement, alertes, versements).
- Le choix explicite d'un système déterministe/explicable plutôt qu'un
  système à apprentissage automatique (§4.4) est un point de discussion
  fort pour la partie "choix d'architecture" ou "discussion critique" d'un
  mémoire — il montre une décision d'ingénierie justifiée par le contexte
  métier (réglementaire, traçabilité), pas une limitation technique subie.
- La démarche de développement (§5) — incréments verticaux, tests réels
  systématiques avant commit, découverte et correction de bugs documentée
  — est un matériau pertinent pour une section méthodologie.
