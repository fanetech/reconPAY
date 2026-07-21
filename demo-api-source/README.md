# demo-api-source

Mini-serveur Node qui sert des transactions et règlements en JSON, avec
filtrage par plage de dates — à utiliser comme source **API externe** dans la
plateforme de réconciliation, pour démontrer/tester l'import planifié à
intervalle régulier.

Les données sont servies depuis **PostgreSQL** (base `demo_source`, dans le
même serveur Postgres que la plateforme principale — pas de conteneur
supplémentaire).

## Installation

```bash
cd demo-api-source
npm install
```

## Base de données

Créer une fois la base et le rôle dédiés (superuser Postgres) :

```bash
docker exec postgres-container psql -U postgres -c "CREATE DATABASE demo_source;"
docker exec postgres-container psql -U postgres -c "CREATE ROLE demo_source LOGIN PASSWORD 'demo_source_pwd';"
docker exec postgres-container psql -U postgres -d demo_source -c \
  "GRANT ALL PRIVILEGES ON DATABASE demo_source TO demo_source; GRANT ALL ON SCHEMA public TO demo_source;"
```

Puis créer les tables (une fois) :

```bash
docker exec -i postgres-container psql -U demo_source -d demo_source <<'SQL'
CREATE TABLE transactions (
  id SERIAL PRIMARY KEY,
  ref TEXT UNIQUE NOT NULL,
  montant BIGINT NOT NULL,
  date_operation TIMESTAMP NOT NULL,
  canal TEXT,
  marchand TEXT
);
CREATE TABLE reglements (
  id SERIAL PRIMARY KEY,
  reference TEXT UNIQUE NOT NULL,
  montant BIGINT NOT NULL,
  date_reglement TIMESTAMP NOT NULL,
  canal TEXT
);
CREATE INDEX idx_tx_date ON transactions(date_operation);
CREATE INDEX idx_reg_date ON reglements(date_reglement);
SQL
```

## Charger les données

```bash
npm run seed     # charge data/transactions.csv et data/reglements.csv dans Postgres
```

Idempotent (upsert par clé naturelle `ref`/`reference`) — remplacez les CSV
dans `data/` par vos propres exports puis relancez `npm run seed` pour
recharger.

## Démarrage du serveur

```bash
npm start          # port 8090 par défaut
# ou : PORT=9000 node server.js
# ou : DATABASE_URL=postgresql://... node server.js
```

## Endpoints

| Route | Description |
|---|---|
| `GET /health` | Ping. |
| `GET /transactions?from=…&to=…` | Transactions (côté LEFT), `from`/`to` optionnels — filtre fait en SQL. |
| `GET /reglements?from=…&to=…` | Règlements (côté RIGHT), `from`/`to` optionnels. |

`from`/`to` acceptent une date simple (`YYYY-MM-DD`) ou un timestamp ISO 8601
complet (`YYYY-MM-DDTHH:mm:ss.sssZ`, envoyé par l'auto-import planifié de la
plateforme pour une fenêtre glissante précise à la minute).

Réponse : `{ "dataset": "...", "from": ..., "to": ..., "count": N, "data": [...] }`.

## Utilisation dans la plateforme

Créer une source de type **API externe** :

- **URL** : `http://localhost:8090/transactions` (ou `/reglements` pour le côté droit)
- **Chemin JSON vers le tableau** : `data`
- **Paramètres de date** (`from`/`to`) : active l'injection automatique de la
  fenêtre glissante par l'auto-import planifié.

Si le backend tourne dans Docker, utilisez `http://host.docker.internal:8090/...`
au lieu de `localhost`.
