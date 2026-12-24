# Déploiement (on-premise)

Procédure de déploiement de la plateforme de réconciliation (ENF-10/11).

## Prérequis

- Docker + Docker Compose.
- Accès au dépôt (monorepo).

## 1. Configuration

```bash
cd infra
bash start.sh        # crée .env avec des secrets générés s'il n'existe pas
```

Pour préparer `.env` à la main plutôt qu'avec `start.sh` : `cp .env.example .env`,
puis renseigner **impérativement** avant la production :
- `POSTGRES_PASSWORD` : mot de passe de la base (lettres et chiffres, par ex.
  `openssl rand -hex 16`).
- `JWT_SECRET` : secret aléatoire long (`openssl rand -hex 32`).
- `CORS_ORIGIN` / `BACKEND_INTERNAL_URL` : URLs réelles.

> **PostgreSQL est un service du compose** (`postgres`, image `postgres:16`) :
> rien à installer ni à créer. Les données vivent dans le volume `postgres_data`.
> Pour utiliser à la place un PostgreSQL déjà présent sur la machine, renseigner
> `DATABASE_URL` dans `.env` (voir `.env.example`) ; le conteneur `postgres` du
> compose démarre alors sans servir.

## 2. Démarrage

### Développement
```bash
bash start.sh                    # première fois : crée .env, construit, démarre
docker compose up -d             # ensuite
```
Exposés sur l'hôte : frontend 3000, backend 3001, Redis 6379, Maildev 1080 et
PostgreSQL 5433 (sur `127.0.0.1` seulement, pour un outil SQL).

### Production
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env up -d --build
```
redis et postgres ne sont **pas** exposés sur l'hôte (réseau interne seul).
`NODE_ENV=production` (cookies `Secure`), `restart: always`. Le seed est
désactivé : il crée des comptes dont le mot de passe est public. Créer le premier
compte administrateur via `/register`.

## 3. Migrations & comptes

Le conteneur backend applique les migrations Prisma au démarrage
(`prisma migrate deploy`). Le service `seed` crée ensuite, **sur une base vide
seulement**, les canaux, partenaires, marchands et comptes de test. Un redémarrage
ne réinitialise donc ni les règles d'alerte ni les rôles d'une base déjà utilisée.

Comptes de test (mot de passe `Password123!`) :
`analyst@`, `supervisor@`, `admin@demo.local`.

Pour rejouer le seed à la main sur une base existante (il réécrit les règles et
les rôles de la structure de démonstration) : `cd backend && npm run seed`.

## 4. Jeu de démonstration

Après avoir généré les CSV (`npm run generate:data` côté backend) :

```bash
cd infra
bash seed-demo.sh
```
Enchaîne ingestion → réconciliation → détection. Ouvrir ensuite
<http://localhost:3000/dashboard>.

## 5. Vérification

```bash
docker compose --env-file .env ps           # tous "healthy"
curl http://localhost:3001/api/health        # backend
```

## Sauvegarde

Le volume `redis_data` porte le cache ; l'état durable vit dans le volume
`postgres_data` — le sauvegarder régulièrement :

```bash
docker exec reconciliation-postgres pg_dump -U reconciliation reconciliation > sauvegarde.sql
```

Pour restaurer sur une autre machine, une fois la pile démarrée avec
`start.sh` (le seed ayant déjà créé les tables), repartir d'une base vide :

```bash
docker compose stop backend frontend
docker exec reconciliation-postgres psql -U reconciliation -d postgres \
  -c "DROP DATABASE reconciliation" -c "CREATE DATABASE reconciliation"
docker exec -i reconciliation-postgres psql -U reconciliation reconciliation < sauvegarde.sql
docker compose start backend frontend
```
`docker compose down -v` supprime les volumes, donc les données.
