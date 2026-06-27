#!/usr/bin/env bash
# Test end-to-end de la plateforme (refonte campagnes). Affiche PASS/FAIL.
set -u
F=http://localhost:3000
AI=http://localhost:8000
PROJ=/Users/pro/Desktop/my/courses/M2/soutenance/project
pass=0; fail=0
ok(){ echo "  ✅ $1"; pass=$((pass+1)); }
ko(){ echo "  ❌ $1"; fail=$((fail+1)); }
jq_get(){ python3 -c "import sys,json;print(json.load(sys.stdin).get('$1',''))" 2>/dev/null; }

echo "════════ 0. SANTÉ DES SERVICES ════════"
[ "$(curl -s -o /dev/null -w '%{http_code}' $F/login)" = "200" ] && ok "Frontend /login (200)" || ko "Frontend login"
[ "$(curl -s $AI/health | jq_get status)" = "ok" ] && ok "Service IA /health (ok)" || ko "Service IA"
agg=$(curl -s http://localhost:3001/api/health/aggregate | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["status"], d["dependencies"]["aiService"]["status"])')
[ "$agg" = "ok ok" ] && ok "Backend + ping IA (chaîne santé)" || ko "Chaîne santé backend→IA ($agg)"

echo "════════ 1. AUTHENTIFICATION & RBAC ════════"
code=$(curl -s -o /dev/null -w '%{http_code}' $F/api/auth/login -X POST -H "Content-Type: application/json" -d '{"email":"analyst@demo.local","password":"Password123!"}')
[ "$code" = "200" ] && ok "Login analyste (200)" || ko "Login analyste ($code)"
curl -s -c /tmp/an.txt -X POST $F/api/auth/login -H "Content-Type: application/json" -d '{"email":"analyst@demo.local","password":"Password123!"}' >/dev/null
curl -s -c /tmp/sup.txt -X POST $F/api/auth/login -H "Content-Type: application/json" -d '{"email":"supervisor@demo.local","password":"Password123!"}' >/dev/null
curl -s -c /tmp/adm.txt -X POST $F/api/auth/login -H "Content-Type: application/json" -d '{"email":"admin@demo.local","password":"Password123!"}' >/dev/null
bad=$(curl -s -o /dev/null -w '%{http_code}' $F/api/auth/login -X POST -H "Content-Type: application/json" -d '{"email":"analyst@demo.local","password":"FAUX"}')
[ "$bad" = "401" -o "$bad" = "400" ] && ok "Mauvais mot de passe rejeté ($bad)" || ko "Mauvais mot de passe ($bad)"
adm_create=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"x","type":"TRANSACTION_SETTLEMENT"}')
[ "$adm_create" = "403" ] && ok "RBAC: ADMIN ne crée pas de campagne (403)" || ko "RBAC admin create ($adm_create)"

echo "════════ 2. CAMPAGNE + RÈGLES ════════"
CID=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E demo","type":"TRANSACTION_SETTLEMENT","category":"TPE"}' | jq_get id)
[ -n "$CID" ] && ok "Création campagne ($CID)" || ko "Création campagne"
rules=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID" | python3 -c 'import sys,json;print(json.load(sys.stdin)["rules"]["stripPrefixes"])')
[ "$rules" = "['STL-']" ] && ok "Règles par défaut pré-remplies (stripPrefixes STL-)" || ko "Règles défaut ($rules)"
pr=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt -X PATCH "$F/api/backend/campaigns/$CID/rules" -H "Content-Type: application/json" -d '{"rules":{"matchKeyFields":["externalRef"],"stripPrefixes":["STL-"],"caseInsensitive":true,"amountTolerance":{"mode":"EXACT","value":0},"considerFees":true,"dateWindow":{"days":2,"businessDays":true},"cardinality":"ONE_TO_ONE","uniqueMatch":true,"detectDuplicates":true}}')
[ "$pr" = "200" ] && ok "Édition des règles (200)" || ko "Édition règles ($pr)"

echo "════════ 3. IMPORT CSV → STAGING → COMMIT ════════"
SL=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
[ -n "$SL" ] && [ -n "$SR" ] && ok "2 sources créées (LEFT/RIGHT)" || ko "Création sources"
UL=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources/$SL/upload" -F "file=@$PROJ/exemples-import/transactions_banque.csv")
BL=$(echo "$UL" | jq_get batchId); SLN=$(echo "$UL" | jq_get staged)
[ "$SLN" = "8" ] && ok "Upload transactions → 8 lignes en staging" || ko "Upload transactions (staged=$SLN)"
UR=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources/$SR/upload" -F "file=@$PROJ/exemples-import/reglements_banque.csv")
BR=$(echo "$UR" | jq_get batchId); SRN=$(echo "$UR" | jq_get staged)
[ "$SRN" = "8" ] && ok "Upload règlements → 8 lignes en staging" || ko "Upload règlements (staged=$SRN)"
# matchingKey normalisée (STL- retiré) côté RIGHT
key=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/batches/$BR/preview?limit=1" | python3 -c 'import sys,json;print(json.load(sys.stdin)["entries"][0]["matchingKey"])' 2>/dev/null)
echo "$key" | grep -q "^STL-" && ko "matchingKey normalisée (encore préfixée: $key)" || ok "matchingKey normalisée côté RIGHT ($key)"
curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/batches/$BL/commit" >/dev/null
curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/batches/$BR/commit" >/dev/null
sumloaded=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/entries/summary" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["left"]+d["right"])')
[ "$sumloaded" = "16" ] && ok "Commit → 16 LedgerEntry LOADED" || ko "Commit LOADED ($sumloaded)"

echo "════════ 4. RAPPROCHEMENT (moteur générique) ════════"
RUN=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}')
mr=$(echo "$RUN" | jq_get matchedCount); dr=$(echo "$RUN" | jq_get discrepancyCount)
[ "$mr" = "6" ] && ok "Run global: 6 appariés" || ko "Run global matched ($mr)"
[ "$dr" = "3" ] && ok "Run global: 3 écarts" || ko "Run global écarts ($dr)"
types=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/match/discrepancies" | python3 -c 'import sys,json;print(",".join(sorted(set(x["type"] for x in json.load(sys.stdin)))))')
[ "$types" = "MISSING_INTERNAL,MISSING_PARTNER,TIMING" ] && ok "Écarts typés corrects (TIMING, MISSING_*)" || ko "Types écarts ($types)"
# Re-run idempotent
RUN2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}')
mr2=$(echo "$RUN2" | jq_get matchedCount)
[ "$mr2" = "6" ] && ok "Re-run idempotent (6 appariés, pas 0)" || ko "Re-run ($mr2)"

echo "════════ 5. IA — MATCHING FLOU + MANUEL ════════"
fz=$(curl -s -X POST $AI/ai/fuzzy-match -H "Content-Type: application/json" -d '{"left":[{"id":"L1","ref":"PAY-2026-1","amount":15000}],"right":[{"id":"R1","ref":"PAY20261","amount":15000}]}' | python3 -c 'import sys,json;p=json.load(sys.stdin)["pairs"];print(p[0]["score"] if p else 0)')
awk "BEGIN{exit !($fz>0.8)}" && ok "Matching flou IA (réfs ≠ → score $fz)" || ko "Fuzzy match ($fz)"
mp=$(curl -s -X POST $AI/ai/suggest-mapping -H "Content-Type: application/json" -d '{"headers":["REFERENCE","MONTANT","DATE_OP"],"sample_rows":[]}' | python3 -c 'import sys,json;s={x["field"]:x["column"] for x in json.load(sys.stdin)["suggestions"]};print(s.get("externalRef"))')
[ "$mp" = "REFERENCE" ] && ok "Suggestion de mapping IA (REFERENCE→externalRef)" || ko "Suggest mapping ($mp)"

echo "════════ 6. DÉTECTION ANOMALIES + RÉENTRAÎNEMENT (RG-12) ════════"
docker exec reconciliation-postgres psql -U reconciliation -d reconciliation -c "DELETE FROM \"Alert\";" >/dev/null 2>&1
d1=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/anomalies/run" | jq_get created)
awk "BEGIN{exit !($d1>0)}" && ok "Détection → $d1 alertes créées" || ko "Détection ($d1)"
d2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/anomalies/run" | jq_get created)
[ "$d1" = "$d2" ] && ok "Détection idempotente (re-run = $d2, pas doublé)" || ko "Détection re-run ($d1 vs $d2)"
AID=$(curl -s -b /tmp/an.txt "$F/api/backend/anomalies" | python3 -c 'import sys,json;a=[x for x in json.load(sys.stdin) if x["scope"]=="MERCHANT"];print(a[0]["id"] if a else "")')
curl -s -b /tmp/an.txt -X POST "$F/api/backend/anomalies/$AID/qualify" -H "Content-Type: application/json" -d '{"status":"FALSE_POSITIVE"}' >/dev/null
rt=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/anomalies/retrain" | jq_get falsePositivesUsed)
awk "BEGIN{exit !($rt>=1)}" && ok "Réentraînement RG-12 ($rt faux positif intégré)" || ko "Réentraînement ($rt)"

echo "════════ 7. AUDIT (RG-13) ════════"
auditcount=$(curl -s -b /tmp/sup.txt "$F/api/backend/audit?limit=50" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))' 2>/dev/null)
awk "BEGIN{exit !($auditcount>0)}" && ok "Piste d'audit consultable (superviseur, $auditcount entrées)" || ko "Audit ($auditcount)"
an_audit=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt "$F/api/backend/audit")
[ "$an_audit" = "403" ] && ok "RBAC: analyste ne lit pas l'audit (403)" || ko "Audit analyste ($an_audit)"

echo "════════ 8. DASHBOARD ════════"
ds=$(curl -s -b /tmp/an.txt "$F/api/backend/dashboard/summary")
echo "$ds" | python3 -c 'import sys,json;d=json.load(sys.stdin);assert d["totals"]["campaigns"]>=1 and "volumeByCategory" in d' 2>/dev/null && ok "Dashboard summary (campagnes, volume par catégorie)" || ko "Dashboard"

echo "════════ NETTOYAGE ════════"
docker exec reconciliation-postgres psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E demo'; DELETE FROM \"Alert\";" >/dev/null 2>&1
curl -s -X POST $AI/ai/retrain/merchant -H "Content-Type: application/json" -d '{"normal_samples":[]}' >/dev/null
echo "  (campagne E2E + alertes purgées, modèle réinitialisé)"

echo ""
echo "════════════════════════════════════════"
echo "  RÉSULTAT : $pass réussis, $fail échoués"
echo "════════════════════════════════════════"
