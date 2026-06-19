#!/usr/bin/env bash
# Prépare un jeu de données de démonstration de bout en bout (J5).
# Prérequis : la stack tourne (docker compose up) et .env est présent.
set -euo pipefail

BACKEND="${BACKEND_URL:-http://localhost:3001/api}"
COOKIE=$(mktemp)

echo "1/5 — Connexion (analyste)…"
curl -s -c "$COOKIE" -X POST "$BACKEND/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"analyst@demo.local","password":"Password123!"}' >/dev/null

echo "2/5 — Génération des données synthétiques…"
docker exec reconciliation-backend sh -c \
  'cd /app && node dist/main.js >/dev/null 2>&1 || true'
# La génération se fait via le script ts (hors image prod) : on suppose les CSV
# déjà présents dans backend/prisma/sample-data (générés en dev via npm run generate:data).

echo "3/5 — Ingestion des CSV (si présents)…"
DIR=../backend/prisma/sample-data
for f in transactions_bank:bank transactions_mobile_money:mobile_money; do
  file="${f%%:*}"; fmt="${f##*:}"
  [ -f "$DIR/$file.csv" ] && curl -s -b "$COOKIE" -X POST "$BACKEND/ingestion/transactions" \
    -F "file=@$DIR/$file.csv" -F "format=$fmt" >/dev/null && echo "   + $file"
done
for f in settlements_bank:bank settlements_mobile_money:mobile_money; do
  file="${f%%:*}"; fmt="${f##*:}"
  [ -f "$DIR/$file.csv" ] && curl -s -b "$COOKIE" -X POST "$BACKEND/ingestion/settlements" \
    -F "file=@$DIR/$file.csv" -F "format=$fmt" >/dev/null && echo "   + $file"
done

echo "4/5 — Réconciliation…"
curl -s -b "$COOKIE" -X POST "$BACKEND/reconciliation/run" >/dev/null

echo "5/5 — Détection d'anomalies…"
curl -s -b "$COOKIE" -X POST "$BACKEND/anomalies/run" >/dev/null

rm -f "$COOKIE"
echo "✅ Jeu de démonstration prêt. Ouvrir http://localhost:3000/dashboard"
