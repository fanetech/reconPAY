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
- `JWT_SECRET` : secret aléatoire long (`openssl rand -hex 32`).
- `DATABASE_URL` : URL du PostgreSQL **externe** (mot de passe fort).
- `CORS_ORIGIN` / `BACKEND_INTERNAL_URL` : URLs réelles.

> **PostgreSQL n'est pas orchestré par le compose** : la plateforme utilise le
> serveur/conteneur Postgres existant de la machine, joint depuis les
> conteneurs via `host.docker.internal`. Créer une fois le rôle et la base :
> ```sql
> CREATE ROLE reconciliation LOGIN PASSWORD '<mot de passe fort>';
> CREATE DATABASE reconciliation OWNER reconciliation;
> ```

## 2. Démarrage

### Développement
```bash
docker compose --env-file .env up --build
```
Les services du compose sont exposés sur l'hôte (6379, 3001, 3000) ;
PostgreSQL reste celui de la machine (5432).

### Production
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env up -d --build
```
redis n'est **pas** exposé sur l'hôte (réseau interne seul).
`NODE_ENV=production` (cookies `Secure`), `restart: always`.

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

Le volume `redis_data` porte le cache ; l'état durable vit dans le
PostgreSQL externe — le sauvegarder régulièrement (ex.
`pg_dump -U reconciliation reconciliation`).
