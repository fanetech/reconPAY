#!/usr/bin/env bash
# Démarre toute la plateforme (PostgreSQL, Redis, backend, frontend) en une commande.
# Au premier lancement, crée .env depuis .env.example avec des secrets aléatoires.
set -euo pipefail
cd "$(dirname "$0")"

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 est introuvable : installer Docker Desktop ou le plugin compose." >&2
  exit 1
fi

if [ ! -f .env ]; then
  if ! command -v openssl >/dev/null 2>&1; then
    echo "openssl est requis pour générer les secrets (ou copier .env.example en .env à la main)." >&2
    exit 1
  fi
  cp .env.example .env
  pg_password=$(openssl rand -hex 16)
  jwt_secret=$(openssl rand -hex 32)
  # sed -i.bak : seule syntaxe identique sous macOS et Linux.
  sed -i.bak "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=${pg_password}/; s/^JWT_SECRET=.*/JWT_SECRET=${jwt_secret}/" .env
  rm -f .env.bak
  echo "Fichier .env créé avec des secrets générés."
fi

echo "Démarrage (le premier lancement construit les images : quelques minutes)…"
docker compose up -d --build

echo "Initialisation de la base…"
for _ in $(seq 1 60); do
  case "$(docker inspect -f '{{.State.Status}}' reconciliation-seed 2>/dev/null || echo absent)" in
    exited | absent) break ;;
  esac
  sleep 2
done
if [ "$(docker inspect -f '{{.State.ExitCode}}' reconciliation-seed 2>/dev/null || echo 0)" != "0" ]; then
  echo "Le seed a échoué : voir « docker logs reconciliation-seed »." >&2
  exit 1
fi

port=$(grep -E '^FRONTEND_PORT=' .env | cut -d= -f2 || true)
port=${port:-3000}
ready=0
for _ in $(seq 1 60); do
  if [ "$(docker inspect -f '{{.State.Health.Status}}' reconciliation-frontend 2>/dev/null || true)" = "healthy" ]; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" != "1" ]; then
  echo "Le frontend n'est pas prêt : voir « docker compose ps » et « docker compose logs »." >&2
  exit 1
fi

echo "Plateforme prête : http://localhost:${port}"
echo "Comptes de démonstration d'une base neuve (mot de passe Password123!) : analyst@demo.local, supervisor@demo.local, admin@demo.local"
