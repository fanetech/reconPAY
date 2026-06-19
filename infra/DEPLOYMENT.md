# Déploiement (on-premise)

Procédure de déploiement de la plateforme de réconciliation (ENF-10/11).

## Prérequis

- Docker + Docker Compose.
- Accès au dépôt (monorepo).

## 1. Configuration

```bash
cd infra
cp .env.example .env
```

Adapter **impérativement** dans `.env` avant la production :
- `POSTGRES_PASSWORD` : mot de passe fort.
- `JWT_SECRET` : secret aléatoire long (`openssl rand -hex 32`).
- `DATABASE_URL` : doit refléter le mot de passe ci-dessus.
- `CORS_ORIGIN` / `BACKEND_INTERNAL_URL` : URLs réelles.

> En cas de conflit de port (PostgreSQL local déjà sur 5432), ajuster
> `POSTGRES_PORT` (le réseau interne Docker reste sur 5432).

## 2. Démarrage

### Développement
```bash
docker compose --env-file .env up --build
```
Tous les services sont exposés sur l'hôte (5432, 6379, 8000, 3001, 3000).

### Production
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env up -d --build
```
postgres / redis / ai-service ne sont **pas** exposés sur l'hôte (réseau interne
seul). `NODE_ENV=production` (cookies `Secure`), `restart: always`.

## 3. Migrations & comptes

Le conteneur backend applique les migrations Prisma au démarrage
(`prisma migrate deploy`). Pour créer les données de référence (canaux,
partenaires, marchands, comptes de test) :

```bash
# depuis backend/ (environnement avec ts-node)
npm run seed
```

Comptes de test (mot de passe `Password123!`) :
`analyst@`, `supervisor@`, `admin@demo.local`.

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

Les volumes `postgres_data` et `redis_data` portent l'état. Sauvegarder
régulièrement `postgres_data` (ex. `pg_dump`).
