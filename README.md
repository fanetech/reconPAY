# Plateforme de réconciliation des paiements multi-canaux

Plateforme de **réconciliation automatique des transactions de paiement**
(TPE, mobile money, e-commerce, virements) augmentée d'un **module de détection
d'anomalies par apprentissage automatique**.

> **Principe fondamental** : l'IA détecte et propose, l'humain décide et valide.
> Aucune action corrective automatique (RG-10).

Voir [`CLAUDE.md`](./CLAUDE.md) pour le contexte complet (architecture, conventions,
règles de gestion, jalons).

---

## Architecture (monorepo)

| Service | Dossier | Stack | Port (dev) |
|---|---|---|---|
| Console back-office | [`frontend/`](./frontend) | Next.js (App Router) + TypeScript | 3000 |
| API métier | [`backend/`](./backend) | NestJS + TypeScript + Prisma | 3001 |
| Détection d'anomalies | [`ai-service/`](./ai-service) | Python 3.11 + FastAPI | 8000 |
| Base de données | — | PostgreSQL 16 | 5432 |
| Cache / temps réel | — | Redis 7 | 6379 |

Types partagés back/front dans [`shared/`](./shared). Orchestration Docker dans
[`infra/`](./infra).

**Flux** : Front → Backend (REST, cookies HttpOnly) → Service IA (REST interne).
Le service IA n'est jamais appelé directement par le front.

---

## Démarrage rapide (Docker)

Prérequis : Docker + Docker Compose.

```bash
# 1. Préparer les variables d'environnement
cp infra/.env.example infra/.env
#    (adapter les mots de passe avant tout déploiement réel)

# 2. Lancer les 5 conteneurs
cd infra
docker compose --env-file .env up --build
```

Une fois les conteneurs démarrés :

- Console : <http://localhost:3000> — affiche le statut des 3 services.
- API health : <http://localhost:3001/api/health>
- API health agrégé (+ ping IA) : <http://localhost:3001/api/health/aggregate>
- Service IA health : <http://localhost:8000/health>

**Critère de réussite J0** : la console affiche « OK » pour le frontend, le
backend et le service IA — le statut de l'IA remontant via le backend.

---

## Développement local (sans Docker)

### Backend (NestJS)
```bash
cd backend
npm install
npm run start:dev      # http://localhost:3001
```

### Service IA (FastAPI)
```bash
cd ai-service
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000   # http://localhost:8000
```

### Frontend (Next.js)
```bash
cd frontend
npm install
npm run dev            # http://localhost:3000
```

> En local sans Docker, le backend cible `http://localhost:8000` pour l'IA et
> le frontend `http://localhost:3001` pour le backend (valeurs par défaut).

---

## Jalons

| Jalon | Statut |
|---|---|
| J0 — Socle technique | ✅ Terminé |
| J1 — Ingestion & modèle de données | ✅ Terminé |
| J2 — Réconciliation déterministe | ✅ Terminé |
| J3 — Workflow écarts & RBAC | ✅ Terminé |
| J4 — Service IA & détection | ✅ Terminé |
| J5 — Dashboard, rapports & déploiement | ✅ Terminé |

Détail des jalons dans [`CLAUDE.md`](./CLAUDE.md) (§9). Déploiement :
[`infra/DEPLOYMENT.md`](./infra/DEPLOYMENT.md).

## Pages de la console

| Page | Rôles | Description |
|---|---|---|
| `/login` | — | Connexion (cookie HttpOnly) |
| `/dashboard` | tous | Indicateurs temps quasi-réel (Recharts) + rapports |
| `/reconciliation` | tous (run: analyste/superviseur) | Lancer, taux, tableau filtrable, écarts |
| `/discrepancies` | tous (traitement: analyste/superviseur) | Workflow des écarts, validation superviseur |
| `/alerts` | tous (qualif: analyste/superviseur) | Alertes IA triées par criticité |
| `/audit` | superviseur/admin | Piste d'audit |
| `/admin` | admin | Gestion utilisateurs/rôles + paramétrage des règles (RuleConfig) |

> Interface refondue avec **shadcn/ui** (Radix + Tailwind), navigation à sidebar,
> thème sombre/clair commutable.

Comptes de test (mot de passe `Password123!`) : `analyst@`, `supervisor@`,
`admin@demo.local`.
