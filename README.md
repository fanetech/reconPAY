# Plateforme intelligente de réconciliation des paiements multi-canaux

Plateforme de **réconciliation automatique des transactions de paiement**
(TPE, mobile money, e-commerce, virements) organisée par **campagnes**, augmentée
d'un **moteur d'indicateurs de pilotage et d'alertes par règles et seuils
paramétrables** — un système déterministe et explicable.

> **Principe fondamental** : le système détecte et propose, l'humain décide et
> valide. Aucune action corrective automatique (RG-10).

Voir [`CLAUDE.md`](./CLAUDE.md) pour le contexte complet (architecture, conventions,
règles de gestion, jalons, perspectives).

---

## Architecture (monorepo)

| Service | Dossier | Stack | Port (dev) |
|---|---|---|---|
| Console back-office | [`frontend/`](./frontend) | Next.js (App Router) + TypeScript | 3000 |
| API métier | [`backend/`](./backend) | NestJS + TypeScript + Prisma | 3001 |
| Base de données | — (externe au compose : Postgres existant de la machine) | PostgreSQL 16 | 5432 |
| Cache / temps réel | — | Redis 7 | 6379 |

Types partagés back/front dans [`shared/`](./shared). Orchestration Docker dans
[`infra/`](./infra).

**Flux** : Front → Backend (REST, cookies HttpOnly, via routes proxy Next.js).
Le backend calcule les indicateurs (cache Redis) et évalue les règles d'alerte.

---

## Démarrage rapide (Docker)

Prérequis : Docker + Docker Compose.

```bash
# 1. Préparer les variables d'environnement
cp infra/.env.example infra/.env
#    (adapter les mots de passe avant tout déploiement réel)

# 2. Lancer les 3 conteneurs (PostgreSQL reste celui de la machine)
cd infra
docker compose --env-file .env up --build
```

Une fois les conteneurs démarrés :

- Console : <http://localhost:3000>
- API health : <http://localhost:3001/api/health>
- API health agrégé (base + Redis) : <http://localhost:3001/api/health/aggregate>

---

## Développement local (sans Docker)

### Backend (NestJS)
```bash
cd backend
npm install
npm run start:dev      # http://localhost:3001
```

### Frontend (Next.js)
```bash
cd frontend
npm install
npm run dev            # http://localhost:3000
```

> En local sans Docker, le frontend cible `http://localhost:3001` pour le
> backend (valeur par défaut).

---

## Jalons

| Jalon | Statut |
|---|---|
| J0 — Socle technique | ✅ Terminé |
| J1 — Ingestion & modèle de données | ✅ Terminé |
| J2 — Réconciliation déterministe | ✅ Terminé |
| J3 — Workflow écarts & RBAC | ✅ Terminé |
| J4 — Indicateurs de pilotage & alertes par seuils | ✅ Terminé |
| J5 — Dashboard, rapports & déploiement | ✅ Terminé |

Détail des jalons dans [`CLAUDE.md`](./CLAUDE.md) (§9). Déploiement :
[`infra/DEPLOYMENT.md`](./infra/DEPLOYMENT.md).

## Pages de la console

| Page | Rôles | Description |
|---|---|---|
| `/login` | — | Connexion (cookie HttpOnly) |
| `/dashboard` | tous | Indicateurs temps quasi-réel (Recharts) + rapports |
| `/campaigns` | tous (actions: analyste/superviseur) | Campagnes de réconciliation : sources, import, rapprochement, pilotage (KPI), alertes, règles |
| `/alerts` | tous (qualif: analyste/superviseur) | Alertes par seuils, par campagne, triées par criticité |
| `/audit` | superviseur/admin | Piste d'audit |
| `/admin` | admin | Gestion utilisateurs/rôles + paramétrage des règles et seuils (RuleConfig, dont `alerting.rules`) |

> Interface refondue avec **shadcn/ui** (Radix + Tailwind), navigation à sidebar,
> thème sombre/clair commutable.

Comptes de test (mot de passe `Password123!`) : `analyst@`, `supervisor@`,
`admin@demo.local`.

---

## Perspectives

L'apprentissage automatique (détection d'anomalies par modèles de séries
temporelles ou d'isolement, seuils adaptatifs, suggestions apprenantes) est une
**perspective d'évolution** documentée dans [`CLAUDE.md`](./CLAUDE.md) §12 —
il ne fait pas partie de la v1.
