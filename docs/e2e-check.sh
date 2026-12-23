#!/usr/bin/env bash
# Test end-to-end de la plateforme (campagnes + indicateurs + alertes par seuils).
# Affiche PASS/FAIL.
set -u
F=http://localhost:3000
PROJ=/Users/pro/Desktop/my/courses/M2/soutenance/project
pass=0; fail=0
ok(){ echo "  ✅ $1"; pass=$((pass+1)); }
ko(){ echo "  ❌ $1"; fail=$((fail+1)); }
jq_get(){ python3 -c "import sys,json;print(json.load(sys.stdin).get('$1',''))" 2>/dev/null; }

echo "════════ 0. TESTS UNITAIRES (logique de décision) ════════"
# Fonctions pures du moteur : comparaison aux seuils, calibrage adaptatif,
# explicabilité, robustesse du MAD. Vérifiables sans base ni cron.
if (cd "$PROJ/backend" && PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH" npx jest --silent >/tmp/jest.log 2>&1); then
  ut=$(grep -oE 'Tests:[[:space:]]+[0-9]+ passed' /tmp/jest.log | grep -oE '[0-9]+' | head -1)
  ok "Tests unitaires du moteur d'alertes (${ut:-?} assertions)"
else
  ko "Tests unitaires ($(grep -oE 'Tests:.*' /tmp/jest.log | head -1))"
fi

echo "════════ 0b. SANTÉ DES SERVICES ════════"
[ "$(curl -s -o /dev/null -w '%{http_code}' $F/login)" = "200" ] && ok "Frontend /login (200)" || ko "Frontend login"
agg=$(curl -s http://localhost:3001/api/health/aggregate | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["status"], d["dependencies"]["database"]["status"], d["dependencies"]["redis"]["status"])')
[ "$agg" = "ok ok ok" ] && ok "Backend + base + Redis (chaîne santé)" || ko "Chaîne santé ($agg)"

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
rules=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID" | python3 -c 'import sys,json;r=json.load(sys.stdin)["rules"];print(r["stripPrefixes"], r.get("assist"))')
[ "$rules" = "['STL-'] True" ] && ok "Règles par défaut (stripPrefixes STL-, assist)" || ko "Règles défaut ($rules)"
pr=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt -X PATCH "$F/api/backend/campaigns/$CID/rules" -H "Content-Type: application/json" -d '{"rules":{"assist":true,"matchingKeys":{"left":["externalRef"],"right":["externalRef"]},"matchKeyFields":["externalRef"],"stripPrefixes":["STL-"],"caseInsensitive":true,"amountTolerance":{"mode":"EXACT","value":0},"considerFees":true,"dateWindow":{"days":2,"businessDays":true},"cardinality":"ONE_TO_ONE","uniqueMatch":true,"detectDuplicates":true}}')
[ "$pr" = "200" ] && ok "Édition des règles (200)" || ko "Édition règles ($pr)"

# Édition des informations de base (nom, catégorie, période) : PATCH partiel,
# le type et les champs non fournis ne doivent pas bouger.
upd=$(curl -s -b /tmp/an.txt -X PATCH "$F/api/backend/campaigns/$CID" -H "Content-Type: application/json" -d '{"name":"E2E demo renommee","category":"ECOMMERCE","periodStart":"2026-01-01","periodEnd":"2026-01-31"}')
updName=$(echo "$upd" | jq_get name)
[ "$updName" = "E2E demo renommee" ] && ok "Édition campagne : nom mis à jour" || ko "Édition campagne nom ($updName)"
updType=$(echo "$upd" | jq_get type)
[ "$updType" = "TRANSACTION_SETTLEMENT" ] && ok "Édition campagne : type inchangé (non modifiable)" || ko "Type modifié à tort ($updType)"
# PATCH partiel (nom seul) : la catégorie posée juste avant doit survivre.
curl -s -o /dev/null -b /tmp/an.txt -X PATCH "$F/api/backend/campaigns/$CID" -H "Content-Type: application/json" -d '{"name":"E2E demo"}'
survived=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID" | jq_get category)
[ "$survived" = "ECOMMERCE" ] && ok "Édition campagne : PATCH partiel préserve les autres champs" || ko "PATCH partiel écrase un champ ($survived)"
admEdit=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X PATCH "$F/api/backend/campaigns/$CID" -H "Content-Type: application/json" -d '{"name":"x"}')
[ "$admEdit" = "403" ] && ok "RBAC: l'ADMIN ne modifie pas une campagne (403)" || ko "RBAC édition admin ($admEdit)"

echo "════════ 3. IMPORT CSV → STAGING → COMMIT ════════"
SL=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
[ -n "$SL" ] && [ -n "$SR" ] && ok "2 sources créées (LEFT/RIGHT)" || ko "Création sources"
# Copie du fichier d'exemple avec un moyen de paiement : le taux d'échec se mesure par moyen de paiement.
awk -F, 'NR==1{print $0",PAYMENT_METHOD";next}{print $0",Orange Money"}' "$PROJ/exemples-import/transactions_banque.csv" > /tmp/e2e_tx_pm.csv
UL=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/sources/$SL/upload" -F "file=@/tmp/e2e_tx_pm.csv")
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
types=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/match/discrepancies" | python3 -c 'import sys,json;print(",".join(sorted(set(x["type"] for x in json.load(sys.stdin)["items"]))))')
[ "$types" = "MISSING_INTERNAL,MISSING_PARTNER,TIMING" ] && ok "Écarts typés corrects (TIMING, MISSING_*)" || ko "Types écarts ($types)"
# Re-run idempotent
RUN2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}')
mr2=$(echo "$RUN2" | jq_get matchedCount)
[ "$mr2" = "6" ] && ok "Re-run idempotent (6 appariés, pas 0)" || ko "Re-run ($mr2)"

echo "════════ 4b. WORKFLOW DES ÉCARTS (RG-06/RG-07) ════════"
DID=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies" | python3 -c 'import sys,json;d=json.load(sys.stdin)["items"];print(d[0]["id"] if d else "")')
tk=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID/take")
[ "$tk" = "201" -o "$tk" = "200" ] && ok "Prise en charge d'un écart par l'analyste" || ko "Prise en charge ($tk)"
pr=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID/propose" -H "Content-Type: application/json" \
  -d '{"amountGap":"12000","comment":"Frais conformes au bareme partenaire."}' | jq_get status)
[ "$pr" = "TO_ADJUST" ] && ok "Proposition d'ajustement → en attente de validation" || ko "Proposition ($pr)"
# RG-06 : l'analyste ne valide pas un ajustement financier.
av=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID/validate")
[ "$av" = "403" ] && ok "RG-06: l'analyste ne valide pas un ajustement (403)" || ko "RG-06 analyste ($av)"
# L'ADMIN non plus (matrice §7 : il ne traite pas les écarts).
dv=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID/validate")
[ "$dv" = "403" ] && ok "RBAC: l'ADMIN ne valide pas un ajustement (403)" || ko "RBAC admin ajustement ($dv)"
sv=$(curl -s -b /tmp/sup.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID/validate" | jq_get status)
[ "$sv" = "RESOLVED" ] && ok "RG-06: le superviseur valide l'ajustement → résolu" || ko "Validation superviseur ($sv)"
# RG-07 : un superviseur qui propose ne valide pas sa propre proposition.
DID2=$(curl -s -b /tmp/sup.txt "$F/api/backend/campaigns/$CID/discrepancies?status=OPEN" | python3 -c 'import sys,json;d=json.load(sys.stdin)["items"];print(d[0]["id"] if d else "")')
if [ -n "$DID2" ]; then
  curl -s -o /dev/null -b /tmp/sup.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID2/propose" -H "Content-Type: application/json" \
    -d '{"comment":"Ajustement propose par le superviseur lui-meme."}'
  own=$(curl -s -b /tmp/sup.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/$DID2/validate" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("statusCode",""))')
  [ "$own" = "400" ] && ok "RG-07: nul ne valide son propre ajustement (400)" || ko "RG-07 auto-validation ($own)"
else
  ko "RG-07: aucun écart ouvert disponible"
fi
# Le travail humain doit survivre a un recalcul.
before=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=RESOLVED" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}'
after=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=RESOLVED" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')
[ "$before" = "$after" ] && [ "$after" != "0" ] && ok "Écarts traités préservés au recalcul ($after résolu(s))" || ko "Survie au recalcul ($before → $after)"

# Recherche d'une transaction précise parmi les écarts (ref=), des deux
# côtés, indépendamment du filtre de statut.
searchable=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies" | python3 -c '
import sys, json
items = json.load(sys.stdin)["items"]
for it in items:
    ref = (it.get("left") or {}).get("externalRef") or (it.get("right") or {}).get("externalRef")
    if ref:
        print(ref)
        break')
if [ -n "$searchable" ]; then
  found=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?ref=$searchable" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["total"])')
  awk "BEGIN{exit !($found>=1)}" 2>/dev/null && ok "Recherche par référence trouve l'écart ($searchable)" || ko "Recherche par référence ($found résultat(s))"
  none=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?ref=REF-INEXISTANTE-ZZZ" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')
  [ "$none" = "0" ] && ok "Recherche par référence: aucune fausse correspondance" || ko "Recherche référence inexistante ($none)"
else
  ko "Recherche par référence: aucun écart avec référence exploitable"
fi

echo "════════ 4c. ESCALADE AUTOMATIQUE DES ÉCARTS (RG-09) ════════"
# Un écart resté OPEN au-delà du délai configuré doit être escaladé sans
# intervention humaine pour le déclenchement (mais sans action financière :
# RG-10) ; un écart récent ou déjà traité ne doit pas l'être.
OLD=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=OPEN" | python3 -c 'import sys,json;d=json.load(sys.stdin)["items"];print(d[0]["id"] if d else "")')
if [ -n "$OLD" ]; then
  # Recule updatedAt de 72h pour simuler un écart ancien, sans attendre le cron horaire.
  docker exec postgres-container psql -U reconciliation -d reconciliation -c \
    "UPDATE \"CampaignDiscrepancy\" SET \"updatedAt\" = now() - interval '72 hours' WHERE id = '$OLD';" >/dev/null 2>&1
  esc1=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/escalate-overdue" | jq_get escalated)
  awk "BEGIN{exit !($esc1>=1)}" 2>/dev/null && ok "RG-09: écart ancien (72h) escaladé automatiquement ($esc1)" || ko "RG-09 escalade ($esc1)"
  st=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=ESCALATED" | python3 -c "import sys,json;d=json.load(sys.stdin)['items'];print('ESCALATED' if any(x['id']=='$OLD' for x in d) else 'absent')")
  [ "$st" = "ESCALATED" ] && ok "RG-09: statut ESCALATED visible sur l'écart" || ko "RG-09 statut ($st)"
  # Idempotent : un écart déjà escaladé ne l'est pas deux fois.
  esc2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/escalate-overdue" | jq_get escalated)
  [ "$esc2" = "0" ] && ok "RG-09: ré-exécution idempotente (0 nouvel écart)" || ko "RG-09 idempotence ($esc2)"
else
  ko "RG-09: aucun écart ouvert disponible pour le test"
fi
# Un écart récent (juste créé/pris en charge) ne doit pas être escaladé.
RECENT=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=IN_PROGRESS" | python3 -c 'import sys,json;d=json.load(sys.stdin)["items"];print(d[0]["id"] if d else "")')
if [ -n "$RECENT" ]; then
  curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/escalate-overdue"
  still=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=IN_PROGRESS" | python3 -c "import sys,json;d=json.load(sys.stdin)['items'];print('present' if any(x['id']=='$RECENT' for x in d) else 'absent')")
  [ "$still" = "present" ] && ok "RG-09: écart récent non escaladé à tort" || ko "RG-09 faux positif ($still)"
fi
# Désactivation : `enabled=false` doit empêcher toute escalade auto. Réutilise
# l'écart déjà escaladé plus haut (peu de garantie qu'un autre OPEN subsiste
# dans une campagne de test à 3 écarts) : le repasser OPEN+ancien puis
# vérifier qu'il n'est PAS ré-escaladé prouve que le drapeau coupe bien le
# déclenchement, indépendamment de l'ancienneté.
curl -s -o /dev/null -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/discrepancy.escalation" -H "Content-Type: application/json" -d '{"value":{"enabled":false,"afterHours":48}}'
docker exec postgres-container psql -U reconciliation -d reconciliation -c \
  "UPDATE \"CampaignDiscrepancy\" SET status = 'OPEN', \"updatedAt\" = now() - interval '200 hours' WHERE id = '$OLD';" >/dev/null 2>&1
esc3=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/escalate-overdue" | jq_get escalated)
[ "$esc3" = "0" ] && ok "RG-09: escalade désactivable (enabled=false → 0)" || ko "RG-09 désactivation ($esc3)"
curl -s -o /dev/null -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/discrepancy.escalation" -H "Content-Type: application/json" -d '{"value":{"enabled":true,"afterHours":48}}'

echo "════════ 4d. ACTIONS EN LOT + REGROUPEMENT PAR TYPE ════════"
# Campagne dédiée avec 3 TIMING garantis (même montant, dates décalées de
# plus de 2 jours) : assez de matière pour tester regroupement et lot sans
# dépendre de ce qui reste des sections précédentes.
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E lot';" >/dev/null 2>&1
CID4=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E lot","type":"TRANSACTION_SETTLEMENT"}' | jq_get id)
SL4=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR4=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
printf 'ref;montant;date\nLOT-001;10000;2026-08-01\nLOT-002;20000;2026-08-01\nLOT-003;30000;2026-08-01\n' > /tmp/e2e_lot_left.csv
printf 'ref;montant;date\nLOT-001;10000;2026-08-08\nLOT-002;20000;2026-08-08\nLOT-003;30000;2026-08-08\n' > /tmp/e2e_lot_right.csv
UL4=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/sources/$SL4/upload" -F "file=@/tmp/e2e_lot_left.csv")
UR4=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/sources/$SR4/upload" -F "file=@/tmp/e2e_lot_right.csv")
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/batches/$(echo "$UL4" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/batches/$(echo "$UR4" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}'

# Regroupement par type : 3 écarts, tous TIMING.
tc=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID4/discrepancies/counts-by-type" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("TIMING",0))')
[ "$tc" = "3" ] && ok "Regroupement par type: 3 TIMING détectés" || ko "Comptage par type (TIMING=$tc)"
byType=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID4/discrepancies?type=TIMING" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["total"])')
[ "$byType" = "3" ] && ok "Filtre par type (TIMING) sur la liste des écarts" || ko "Filtre type ($byType)"

DIDS=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID4/discrepancies" | python3 -c 'import sys,json;print(json.dumps([x["id"] for x in json.load(sys.stdin)["items"]]))')

# Lot : prise en charge de 2 des 3 écarts OPEN.
IDS2=$(echo "$DIDS" | python3 -c 'import sys,json;print(json.dumps(json.load(sys.stdin)[:2]))')
bt=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/discrepancies/batch" -H "Content-Type: application/json" -d "{\"ids\":$IDS2,\"action\":\"take\"}")
btu=$(echo "$bt" | jq_get updated)
[ "$btu" = "2" ] && ok "Lot: prise en charge de 2 écarts d'un coup" || ko "Lot take ($bt)"
# Ré-exécuter le même lot ne doit plus rien prendre (déjà IN_PROGRESS) : skipped=2.
bt2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/discrepancies/batch" -H "Content-Type: application/json" -d "{\"ids\":$IDS2,\"action\":\"take\"}")
bt2s=$(echo "$bt2" | jq_get skipped)
[ "$bt2s" = "2" ] && ok "Lot: ré-exécution ignore les écarts déjà pris en charge (skipped=2)" || ko "Lot take idempotent ($bt2)"

# Lot : validation directe TIMING (les 2 IN_PROGRESS) -> TO_ADJUST, pas RESOLVED
# (RG-06 s'applique toujours, le lot ne raccourcit pas la validation superviseur).
bvt=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/discrepancies/batch" -H "Content-Type: application/json" -d "{\"ids\":$IDS2,\"action\":\"validate-timing\"}")
bvtu=$(echo "$bvt" | jq_get updated)
[ "$bvtu" = "2" ] && ok "Lot: validation directe TIMING (2 écarts → à valider)" || ko "Lot validate-timing ($bvt)"
toAdjust=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID4/discrepancies?status=TO_ADJUST" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')
[ "$toAdjust" = "2" ] && ok "Lot TIMING: statut TO_ADJUST (RG-06 non contourné)" || ko "Lot TIMING statut ($toAdjust)"

# Lot : écarter le 3e écart, encore OPEN, avec justification obligatoire.
ID3=$(echo "$DIDS" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d[2])')
noComment=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/discrepancies/batch" -H "Content-Type: application/json" -d "{\"ids\":[\"$ID3\"],\"action\":\"discard\"}" | jq_get statusCode)
[ "$noComment" = "400" ] && ok "Lot: justification obligatoire pour écarter (400 sans)" || ko "Lot discard sans motif ($noComment)"
bd=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID4/discrepancies/batch" -H "Content-Type: application/json" -d "{\"ids\":[\"$ID3\"],\"action\":\"discard\",\"comment\":\"Ecart non fonde apres verification en lot.\"}" | jq_get updated)
[ "$bd" = "1" ] && ok "Lot: écart d'un écart avec justification commune" || ko "Lot discard ($bd)"

# Scope par campagne : un lot passé sur CID ne doit toucher aucun écart de CID4.
foreign=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/discrepancies/batch" -H "Content-Type: application/json" -d "{\"ids\":$IDS2,\"action\":\"take\"}" | jq_get updated)
[ "$foreign" = "0" ] && ok "Lot: aucun effet sur un écart d'une autre campagne (updated=0)" || ko "Scope campagne lot ($foreign)"

docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E lot';" >/dev/null 2>&1
rm -f /tmp/e2e_lot_left.csv /tmp/e2e_lot_right.csv

echo "════════ 4e. SUGGESTION D'AJUSTEMENT FEES (historique par partenaire) ════════"
# Deux FEES du même partenaire (même source droite), écart de montant proche
# (500 FCFA sur 10000) : une fois le premier résolu avec une justification,
# le second doit se voir proposer cette même justification.
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E fees';" >/dev/null 2>&1
CID5=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E fees","type":"TRANSACTION_SETTLEMENT"}' | jq_get id)
SL5=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR5=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
printf 'ref;montant;date\nFEE-001;10000;2026-08-01\nFEE-002;20000;2026-08-01\n' > /tmp/e2e_fees_left.csv
printf 'ref;montant;date\nFEE-001;9500;2026-08-01\nFEE-002;19500;2026-08-01\n' > /tmp/e2e_fees_right.csv
UL5=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/sources/$SL5/upload" -F "file=@/tmp/e2e_fees_left.csv")
UR5=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/sources/$SR5/upload" -F "file=@/tmp/e2e_fees_right.csv")
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/batches/$(echo "$UL5" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/batches/$(echo "$UR5" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}'

FEE_IDS=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID5/discrepancies?type=FEES" | python3 -c 'import sys,json;print(json.dumps([x["id"] for x in json.load(sys.stdin)["items"]]))')
FEE1=$(echo "$FEE_IDS" | python3 -c 'import sys,json;print(json.load(sys.stdin)[0])')
FEE2=$(echo "$FEE_IDS" | python3 -c 'import sys,json;print(json.load(sys.stdin)[1])')

# Avant toute résolution : aucune suggestion (pas encore de précédent).
# NestJS sérialise un retour `null` en corps vide (pas le littéral JSON "null").
none=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID5/discrepancies/$FEE1/suggest-adjustment")
[ -z "$none" ] && ok "FEES: aucune suggestion sans précédent résolu" || ko "FEES suggestion précoce ($none)"

# Résoudre le premier avec une justification explicite.
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID5/discrepancies/$FEE1/propose" -H "Content-Type: application/json" -d '{"amountGap":"500","comment":"Frais de retrait GIM-UEMOA 5% appliques par le partenaire."}'
curl -s -o /dev/null -b /tmp/sup.txt -X POST "$F/api/backend/campaigns/$CID5/discrepancies/$FEE1/validate"

# Le second (même partenaire, écart proche 500/10000≈2.5%) doit être suggéré.
sug=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID5/discrepancies/$FEE2/suggest-adjustment")
sugComment=$(echo "$sug" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["comment"] if d else "")' 2>/dev/null)
[ "$sugComment" = "Frais de retrait GIM-UEMOA 5% appliques par le partenaire." ] && ok "FEES: suggestion proposée à partir du cas résolu du même partenaire" || ko "FEES suggestion ($sug)"
sugOcc=$(echo "$sug" | jq_get occurrences)
[ "$sugOcc" = "1" ] && ok "FEES: occurrences comptées (1 cas similaire)" || ko "FEES occurrences ($sugOcc)"

docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E fees';" >/dev/null 2>&1
rm -f /tmp/e2e_fees_left.csv /tmp/e2e_fees_right.csv

echo "════════ 4f. TABLEAU DE BORD MINI + EXPORT FILTRÉ + FILTRE CANAL ════════"
# Réutilise CID (campagne principale) : déjà des écarts OPEN/IN_PROGRESS/RESOLVED
# des sections précédentes, de quoi peupler un résumé non trivial.
sm=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies/summary")
smOpen=$(echo "$sm" | jq_get open)
awk "BEGIN{exit !($smOpen>=0)}" 2>/dev/null && ok "Résumé: champ open présent ($smOpen)" || ko "Résumé open ($sm)"
smHasAge=$(echo "$sm" | python3 -c 'import sys,json;print("avgAgeDays" in json.load(sys.stdin))')
[ "$smHasAge" = "True" ] && ok "Résumé: âge moyen exposé" || ko "Résumé avgAgeDays absent"

# Export filtré (CSV) : uniquement les écarts RESOLVED de CID, colonnes de workflow.
csv=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies/export.csv?status=RESOLVED")
csvHeader=$(echo "$csv" | head -1)
echo "$csvHeader" | grep -q "VALIDE_PAR" && ok "Export filtré: colonnes de workflow (VALIDE_PAR)" || ko "Export filtré en-tête ($csvHeader)"
csvLines=$(echo "$csv" | tail -n +2 | grep -c .)
resolvedCount=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?status=RESOLVED" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')
[ "$csvLines" = "$resolvedCount" ] && ok "Export filtré: $csvLines ligne(s), cohérent avec le filtre statut ($resolvedCount)" || ko "Export filtré lignes ($csvLines vs $resolvedCount)"

# Filtre par canal (catégorie) sur la liste des écarts.
catAny=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies" | python3 -c 'import sys,json;d=json.load(sys.stdin)["items"];print(next((x["left"]["category"] for x in d if x.get("left") and x["left"].get("category")), next((x["right"]["category"] for x in d if x.get("right") and x["right"].get("category")), "")))')
if [ -n "$catAny" ]; then
  byCat=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/discrepancies?category=$catAny" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')
  awk "BEGIN{exit !($byCat>=1)}" 2>/dev/null && ok "Filtre par canal ($catAny): $byCat écart(s)" || ko "Filtre canal ($byCat)"
else
  ko "Filtre par canal: aucune catégorie exploitable sur les écarts existants"
fi

echo "════════ 4g. ARBITRAGE D'UN ÉCART ESCALADÉ & ATTRIBUTION ════════"
# Un écart escaladé attend un superviseur ; un écart en cours appartient à son
# attributaire. Le superviseur garde la main sur les deux.
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E arbitrage';" >/dev/null 2>&1
CID7=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E arbitrage","type":"TRANSACTION_SETTLEMENT"}' | jq_get id)
SL7=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR7=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
printf 'ref;montant;date\nARB-001;10000;2026-08-01\nARB-002;20000;2026-08-01\nARB-003;30000;2026-08-01\nARB-004;40000;2026-08-01\n' > /tmp/e2e_arb_left.csv
printf 'ref;montant;date\nARB-001;10000;2026-08-08\nARB-002;20000;2026-08-08\nARB-003;30000;2026-08-08\nARB-004;40000;2026-08-08\n' > /tmp/e2e_arb_right.csv
UL7=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/sources/$SL7/upload" -F "file=@/tmp/e2e_arb_left.csv")
UR7=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/sources/$SR7/upload" -F "file=@/tmp/e2e_arb_right.csv")
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/batches/$(echo "$UL7" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/batches/$(echo "$UR7" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID7/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}'
D7="$F/api/backend/campaigns/$CID7/discrepancies"
A7=$(curl -s -b /tmp/an.txt "$D7" | python3 -c 'import sys,json;print(" ".join(x["id"] for x in json.load(sys.stdin)["items"]))')
set -- $A7; E1=$1; E2=$2; E3=$3; E4=$4
post(){ local body="${4:-}"; [ -z "$body" ] && body='{}'; curl -s -o /dev/null -w '%{http_code}' -b "$1" -X POST "$D7/$2/$3" -H "Content-Type: application/json" -d "$body"; }
state(){ curl -s -b /tmp/sup.txt "$D7?pageSize=50" | python3 -c "import sys,json;print(next(x['status'] for x in json.load(sys.stdin)['items'] if x['id']=='$1'))"; }

# Escalade par l'analyste : il ne peut plus rien faire dessus, le superviseur reprend.
post /tmp/an.txt $E1 escalate >/dev/null
[ "$(state $E1)" = "ESCALATED" ] && ok "Écart escaladé par l'analyste (ESCALATED)" || ko "Escalade ($(state $E1))"
[ "$(post /tmp/an.txt $E1 discard '{"comment":"tentative analyste"}')" = "403" ] && ok "Analyste: écarter un écart escaladé refusé (403)" || ko "Analyste discard sur escaladé"
[ "$(post /tmp/an.txt $E1 reopen)" = "403" ] && ok "Analyste: reprise d'un écart escaladé refusée (403)" || ko "Analyste reopen"
[ "$(post /tmp/sup.txt $E1 reopen)" = "201" ] && ok "Superviseur: reprend l'arbitrage (→ EN COURS)" || ko "Superviseur reopen"
[ "$(state $E1)" = "IN_PROGRESS" ] && ok "Écart repris: statut IN_PROGRESS" || ko "Statut après reprise ($(state $E1))"

# L'analyste qui avait escaladé n'a plus la main sur l'écart repris.
[ "$(post /tmp/an.txt $E1 escalate)" = "403" ] && ok "Analyste: ré-escalader l'écart repris refusé (403)" || ko "Analyste escalate sur écart repris"
[ "$(post /tmp/an.txt $E1 propose '{"comment":"tentative analyste"}')" = "403" ] && ok "Analyste: proposer sur l'écart repris refusé (403)" || ko "Analyste propose sur écart repris"
[ "$(post /tmp/an.txt $E1 discard '{"comment":"tentative analyste"}')" = "403" ] && ok "Analyste: écarter l'écart repris refusé (403)" || ko "Analyste discard sur écart repris"
[ "$(state $E1)" = "IN_PROGRESS" ] && ok "Écart repris inchangé après les tentatives de l'analyste" || ko "Écart modifié ($(state $E1))"

# Même règle dans le lot : l'écart d'un autre est ignoré (skipped), pas forcé.
bl=$(curl -s -b /tmp/an.txt -X POST "$D7/batch" -H "Content-Type: application/json" -d "{\"ids\":[\"$E1\"],\"action\":\"discard\",\"comment\":\"lot analyste\"}")
[ "$(echo "$bl" | jq_get updated)" = "0" ] && [ "$(echo "$bl" | jq_get skipped)" = "1" ] && ok "Lot analyste: écart d'un autre ignoré (updated=0, skipped=1)" || ko "Lot sur écart d'autrui ($bl)"
bv=$(curl -s -b /tmp/an.txt -X POST "$D7/batch" -H "Content-Type: application/json" -d "{\"ids\":[\"$E1\"],\"action\":\"validate-timing\"}")
[ "$(echo "$bv" | jq_get updated)" = "0" ] && ok "Lot TIMING: écart d'un autre ignoré" || ko "Lot validate-timing sur écart d'autrui ($bv)"

# Un analyste traite l'écart qu'il a pris en charge, pas celui d'un autre.
post /tmp/an.txt $E2 take >/dev/null
[ "$(post /tmp/an.txt $E2 propose '{"comment":"ajustement proposé par l analyste"}')" = "201" ] && ok "Analyste: traite l'écart qu'il a pris en charge" || ko "Analyste sur son propre écart"
post /tmp/sup.txt $E3 take >/dev/null
an3=$(curl -s -b /tmp/an.txt "$D7?pageSize=50" | python3 -c "import sys,json;print(next(x.get('assignedToName') or '' for x in json.load(sys.stdin)['items'] if x['id']=='$E3'))")
[ -n "$an3" ] && ok "Liste: le nom de l'attributaire accompagne l'écart pris en charge" || ko "Nom de l'attributaire absent"
[ "$(post /tmp/an.txt $E3 discard '{"comment":"tentative analyste"}')" = "403" ] && ok "Analyste: écart pris en charge par le superviseur → refusé (403)" || ko "Analyste sur écart du superviseur"

# Le superviseur garde un droit de reprise sur l'écart en cours d'un analyste.
post /tmp/an.txt $E4 take >/dev/null
[ "$(post /tmp/sup.txt $E4 discard '{"comment":"reprise superviseur"}')" = "201" ] && ok "Superviseur: garde la main sur l'écart en cours d'un analyste" || ko "Superviseur sur écart d'analyste"

# Après refus d'un ajustement, la main revient au proposant seul.
post /tmp/sup.txt $E2 reject '{"comment":"à reprendre"}' >/dev/null
[ "$(state $E2)" = "IN_PROGRESS" ] && ok "Refus d'ajustement: l'écart repasse en cours" || ko "Statut après refus ($(state $E2))"
[ "$(post /tmp/an.txt $E2 propose '{"comment":"nouvelle proposition de l analyste"}')" = "201" ] && ok "Refus d'ajustement: la main revient au proposant" || ko "Proposant après refus"

echo "════════ 4h. HISTORIQUE DES APPARIEMENTS MANUELS ════════"
M7="$F/api/backend/campaigns/$CID7/match"
h0=$(curl -s -b /tmp/an.txt "$M7/manual-history" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')
[ "$h0" = "0" ] && ok "Historique vide avant tout appariement manuel" || ko "Historique initial ($h0)"
UN=$(curl -s -b /tmp/an.txt "$M7/unmatched")
ML=$(echo "$UN" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["left"][0]["id"])')
MR=$(echo "$UN" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["right"][0]["id"])')
curl -s -o /dev/null -b /tmp/an.txt -X POST "$M7/manual" -H "Content-Type: application/json" -d "{\"leftId\":\"$ML\",\"rightId\":\"$MR\"}"
hist=$(curl -s -b /tmp/an.txt "$M7/manual-history")
[ "$(echo "$hist" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')" = "1" ] && ok "Appariement manuel listé dans l'historique" || ko "Historique après appariement ($hist)"
[ "$(echo "$hist" | python3 -c 'import sys,json;h=json.load(sys.stdin)[0];print(bool(h["left"]) and bool(h["right"]))')" = "True" ] && ok "Historique: références gauche et droite présentes" || ko "Références de l'historique"
[ "$(echo "$hist" | python3 -c 'import sys,json;print(json.load(sys.stdin)[0]["matchedBy"])')" = "Awa Analyste" ] && ok "Historique: auteur de l'appariement (Awa Analyste)" || ko "Auteur de l'historique"

echo "════════ 4i. REMBOURSEMENT D'UN ÉCART (MANQUANT PARTENAIRE / DOUBLON) ════════"
# Le remboursement est un constat (jamais un ordre de paiement) : il suit le
# parcours d'un ajustement, donc RG-06/07. Seuls DUPLICATE et MISSING_PARTNER y ouvrent droit.
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E remboursement';" >/dev/null 2>&1
CID8=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E remboursement","type":"TRANSACTION_SETTLEMENT"}' | jq_get id)
SL8=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR8=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
printf 'ref;montant;date\nRMB-001;12000;2026-08-01\nRMB-002;8000;2026-08-01\nRMB-003;5000;2026-08-01\nRMB-004;7000;2026-08-01\n' > /tmp/e2e_rmb_left.csv
printf 'ref;montant;date\nRMB-003;5000;2026-08-01\nRMB-004;7000;2026-08-10\n' > /tmp/e2e_rmb_right.csv
UL8=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/sources/$SL8/upload" -F "file=@/tmp/e2e_rmb_left.csv")
UR8=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/sources/$SR8/upload" -F "file=@/tmp/e2e_rmb_right.csv")
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/batches/$(echo "$UL8" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/batches/$(echo "$UR8" | jq_get batchId)/commit"
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID8/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}'
D8="$F/api/backend/campaigns/$CID8/discrepancies"
ids_of(){ curl -s -b /tmp/an.txt "$D8?type=$1&pageSize=50" | python3 -c 'import sys,json;print(" ".join(x["id"] for x in json.load(sys.stdin)["items"]))'; }
set -- $(ids_of MISSING_PARTNER); M1=$1; M2=$2
set -- $(ids_of TIMING); T1=$1
post8(){ curl -s -o /tmp/p8.out -w '%{http_code}' -b "$1" -X POST "$D8/$2/$3" -H "Content-Type: application/json" -d "$4"; }

[ "$(post8 /tmp/an.txt $T1 propose '{"comment":"tentative de remboursement","refundMethod":"CASH","refundAmount":"7000"}')" = "400" ] && ok "Remboursement refusé sur un écart de délai (400)" || ko "Remboursement sur TIMING"
[ "$(post8 /tmp/an.txt $M1 propose '{"comment":"montant sans mode","refundAmount":"12000"}')" = "400" ] && ok "Remboursement refusé sans le mode utilisé (400)" || ko "Remboursement sans mode"
[ "$(post8 /tmp/an.txt $M1 propose '{"comment":"mode invalide","refundMethod":"BITCOIN","refundAmount":"12000"}')" = "400" ] && ok "Mode de remboursement inconnu refusé (400)" || ko "Mode inconnu"
rf=$(post8 /tmp/an.txt $M1 propose '{"comment":"client débité sans règlement, remboursé","refundMethod":"MOBILE_MONEY","refundAmount":"12000","refundReference":"RMB-REF-1"}')
[ "$rf" = "201" ] && ok "Analyste: propose un remboursement (201)" || ko "Proposition de remboursement ($rf)"
[ "$(curl -s -b /tmp/an.txt "$D8?refunded=true" | python3 -c 'import sys,json;print(json.load(sys.stdin)["total"])')" = "0" ] && ok "Pas « remboursé » avant la validation du superviseur" || ko "Remboursé avant validation"
[ "$(post8 /tmp/an.txt $M1 validate '{}')" = "403" ] && ok "RG-06: l'analyste ne valide pas un remboursement (403)" || ko "Analyste valide remboursement"
[ "$(post8 /tmp/sup.txt $M1 validate '{}')" = "201" ] && ok "Superviseur: valide le remboursement" || ko "Validation du remboursement"
rl=$(curl -s -b /tmp/an.txt "$D8?refunded=true")
[ "$(echo "$rl" | python3 -c 'import sys,json;d=json.load(sys.stdin);i=d["items"][0];print(d["total"], i["status"], i["refundMethod"], i["refundAmount"], i["refundReference"], bool(i["refundedAt"]))')" = "1 RESOLVED MOBILE_MONEY 12000 RMB-REF-1 True" ] && ok "Filtre « remboursés »: mode, montant, référence et date de remboursement" || ko "Filtre remboursés ($rl)"
[ "$(curl -s -b /tmp/an.txt "$D8/counts" | jq_get REFUNDED)" = "1" ] && ok "Compteur REFUNDED = 1" || ko "Compteur REFUNDED"

# Un remboursement refusé par le superviseur ne reste pas affiché.
post8 /tmp/an.txt $M2 propose '{"comment":"remboursement à contrôler","refundMethod":"CASH","refundAmount":"8000"}' >/dev/null
post8 /tmp/sup.txt $M2 reject '{"comment":"preuve manquante"}' >/dev/null
[ "$(curl -s -b /tmp/an.txt "$D8?pageSize=50" | python3 -c "import sys,json;print([x['refundMethod'] for x in json.load(sys.stdin)['items'] if x['id']=='$M2'][0])")" = "None" ] && ok "Remboursement refusé: les champs sont effacés (nouvelle proposition à faire)" || ko "Champs conservés après refus"

# Export filtré et tableau de bord (cache Redis vidé pour lire l'état courant).
curl -s -b /tmp/an.txt "$D8/export.csv?refunded=true" | grep -q "MODE_REMBOURSEMENT" && curl -s -b /tmp/an.txt "$D8/export.csv?refunded=true" | grep -q "MOBILE_MONEY" && ok "Export filtré: colonnes et valeurs de remboursement" || ko "Export remboursements"
docker exec reconciliation-redis sh -c "redis-cli --scan --pattern 'dashboard:summary:*' | xargs -r redis-cli DEL" >/dev/null 2>&1
dr=$(curl -s -b /tmp/an.txt "$F/api/backend/dashboard/summary" | python3 -c 'import sys,json;r=json.load(sys.stdin)["refunds"];print(r["count"]>=1 and int(r["amount"])>=12000 and any(m["method"]=="MOBILE_MONEY" for m in r["byMethod"]))')
[ "$dr" = "True" ] && ok "Tableau de bord: remboursements (nombre, montant, répartition par mode)" || ko "Dashboard remboursements ($dr)"

echo "════════ 5. SUGGESTIONS PAR SIMILARITÉ ════════"
sg=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/match/suggestions" | python3 -c 'import sys,json;d=json.load(sys.stdin);print("list" if isinstance(d,list) else "err")')
[ "$sg" = "list" ] && ok "Endpoint suggestions (liste scorée, déterministe)" || ko "Suggestions ($sg)"

echo "════════ 5b. GARDE-FOU: PAS D'ALERTE SANS DONNÉES DES 2 CÔTÉS ════════"
# Reproduit le cas signalé : source gauche chargée, droite pas encore
# validée (STAGED) -> autoMatchRate vaudrait 0 faute de dénominateur et
# déclencherait une alerte CRITICAL trompeuse (rapprochement jamais tenté,
# pas rapprochement en échec).
CID3=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E garde-fou alertes","type":"TRANSACTION_SETTLEMENT"}' | jq_get id)
SL3=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR3=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/sources" -H "Content-Type: application/json" -d '{"label":"Reglements","kind":"CSV","side":"RIGHT"}' | jq_get id)
UL3=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/sources/$SL3/upload" -F "file=@$PROJ/exemples-import/transactions_banque.csv")
BL3=$(echo "$UL3" | jq_get batchId)
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/batches/$BL3/commit"
# La droite reste volontairement en STAGED (uploadée, jamais validée).
UR3=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/sources/$SR3/upload" -F "file=@$PROJ/exemples-import/reglements_banque.csv")
BR3=$(echo "$UR3" | jq_get batchId)
guard1=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/alerts/run" | jq_get created)
[ "$guard1" = "0" ] && ok "Aucune alerte tant que la droite n'est pas chargée (created=0)" || ko "Garde-fou côté manquant (created=$guard1)"
# Une fois la droite validée (LOADED des 2 côtés, sans rapprochement lancé),
# l'évaluation reprend normalement. On committe CE lot précis (pas de
# ré-upload : l'idempotence sur externalRef le rendrait vide, staged=0).
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/batches/$BR3/commit"
guard2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID3/alerts/run" | jq_get created)
awk "BEGIN{exit !($guard2>=1)}" 2>/dev/null && ok "Évaluation reprend une fois les 2 côtés chargés (created=$guard2)" || ko "Reprise après chargement complet (created=$guard2)"

echo "════════ 6. INDICATEURS + ALERTES PAR SEUILS (RG-10/11/12) ════════"
IND=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/indicators/refresh")
rate=$(echo "$IND" | jq_get autoMatchRate)
[ "$rate" = "0.75" ] && ok "Indicateurs: taux auto-match 0.75 (12/16)" || ko "Indicateurs ($rate)"
hasPM=$(echo "$IND" | python3 -c 'import sys,json;print("volumeByPaymentMethod" in json.load(sys.stdin))' 2>/dev/null)
[ "$hasPM" = "True" ] && ok "Indicateurs: volumeByPaymentMethod présent (distinct de volumeByCategory)" || ko "volumeByPaymentMethod absent"
d1=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/alerts/run" | jq_get created)
awk "BEGIN{exit !($d1>=2)}" && ok "Évaluation des seuils → $d1 alertes (taux < 80 %, échec canal > 20 %)" || ko "Évaluation seuils ($d1)"
d2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/alerts/run" | jq_get created)
[ "$d1" = "$d2" ] && ok "Évaluation idempotente (re-run = $d2, pas doublé)" || ko "Évaluation re-run ($d1 vs $d2)"
expl=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c 'import sys,json;a=json.load(sys.stdin);print("ok" if a and all(x["context"].get("explanation") for x in a) else "vide")')
[ "$expl" = "ok" ] && ok "Alertes explicables (valeur observée + seuil dans le contexte)" || ko "Explication alertes ($expl)"
AID=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c 'import sys,json;a=json.load(sys.stdin);print(a[0]["id"] if a else "")')
q=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt -X POST "$F/api/backend/alerts/$AID/qualify" -H "Content-Type: application/json" -d '{"status":"FALSE_POSITIVE"}')
[ "$q" = "200" -o "$q" = "201" ] && ok "Qualification d'alerte (RG-12: guide l'ajustement des seuils)" || ko "Qualification ($q)"
# Qualification en lot : seules les alertes OUVERTES de la structure sont
# touchées ; une alerte déjà tranchée est ignorée, pas écrasée. L'escalade a
# son propre endpoint (note commune obligatoire), testé plus bas.
# On ne prend qu'UNE alerte ouverte : le lot doit rester démonstratif sans
# assécher les alertes dont les tests suivants (escalade) ont besoin.
batch_ids=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c '
import sys, json
alerts = json.load(sys.stdin)
open_ids = [a["id"] for a in alerts if a["status"] == "OPEN"][:1]
done_ids = [a["id"] for a in alerts if a["status"] == "FALSE_POSITIVE"][:1]
print(json.dumps(open_ids + done_ids))')
bres=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/alerts/qualify-batch" -H "Content-Type: application/json" -d "{\"ids\":$batch_ids,\"status\":\"WATCHING\"}")
bupd=$(echo "$bres" | jq_get updated)
awk "BEGIN{exit !($bupd>=1)}" 2>/dev/null && ok "Qualification en lot ($bupd alerte(s) qualifiée(s) d'un coup)" || ko "Qualification en lot ($bres)"
# L'alerte qualifiée FALSE_POSITIVE plus haut ne doit pas avoir été écrasée.
kept=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c 'import sys,json;print(len([a for a in json.load(sys.stdin) if a["status"]=="FALSE_POSITIVE"]))')
awk "BEGIN{exit !($kept>=1)}" 2>/dev/null && ok "Lot: une alerte déjà tranchée n'est pas réécrite" || ko "Lot a écrasé une qualification ($kept)"
# Escalade et clôture restent individuelles.
bbad=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/alerts/qualify-batch" -H "Content-Type: application/json" -d '{"ids":["11111111-1111-4111-8111-111111111111"],"status":"ESCALATED"}' | jq_get statusCode)
[ "$bbad" = "400" ] && ok "Lot de qualification: statut non qualifiable refusé (400)" || ko "Lot statut non qualifiable ($bbad)"
badm=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X POST "$F/api/backend/alerts/qualify-batch" -H "Content-Type: application/json" -d '{"ids":["11111111-1111-4111-8111-111111111111"],"status":"CONFIRMED"}')
[ "$badm" = "403" ] && ok "RBAC: l'ADMIN ne qualifie pas en lot (403)" || ko "RBAC lot admin ($badm)"
# Escalade en lot : note commune, uniquement sur les alertes déjà qualifiées.
esc_ids=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c '
import sys, json
alerts = json.load(sys.stdin)
ok_ids = [a["id"] for a in alerts if a["status"] in ("CONFIRMED", "WATCHING")]
no_ids = [a["id"] for a in alerts if a["status"] == "FALSE_POSITIVE"][:1]
print(json.dumps(ok_ids + no_ids))')
eres=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/alerts/escalate-batch" -H "Content-Type: application/json" \
  -d "{\"ids\":$esc_ids,\"note\":\"Incident partenaire confirme, a arbitrer.\"}")
eesc=$(echo "$eres" | jq_get escalated)
awk "BEGIN{exit !($eesc>=1)}" 2>/dev/null && ok "Escalade en lot ($eesc alerte(s), note commune)" || ko "Escalade en lot ($eres)"
# Un faux positif n'est pas escaladable : il doit être ignoré, pas escaladé.
efp=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c 'import sys,json;print(len([a for a in json.load(sys.stdin) if a["status"]=="FALSE_POSITIVE"]))')
awk "BEGIN{exit !($efp>=1)}" 2>/dev/null && ok "Lot: un faux positif n'est pas escaladé" || ko "Faux positif escaladé ($efp)"
# La note d'investigation est obligatoire et explicite.
enote=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/alerts/escalate-batch" -H "Content-Type: application/json" -d '{"ids":["11111111-1111-4111-8111-111111111111"],"note":"ok"}' | jq_get statusCode)
[ "$enote" = "400" ] && ok "Lot: note d'investigation obligatoire (400)" || ko "Note lot ($enote)"
# L'escalade en lot reste nominative : la séparation des tâches s'applique.
esc_one=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c 'import sys,json;a=[x for x in json.load(sys.stdin) if x["status"]=="ESCALATED"];print(a[0]["id"] if a else "")')
if [ -n "$esc_one" ]; then
  esc_self=$(curl -s -b /tmp/sup.txt "$F/api/backend/campaigns/$CID/alerts" >/dev/null; curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt -X POST "$F/api/backend/alerts/$esc_one/resolve" -H "Content-Type: application/json" -d '{"note":"cloture"}')
  [ "$esc_self" = "403" ] && ok "Lot: l'analyste ne clôture pas (403, clôture réservée au superviseur)" || ko "Clôture analyste après lot ($esc_self)"
fi
eadm=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X POST "$F/api/backend/alerts/escalate-batch" -H "Content-Type: application/json" -d '{"ids":["11111111-1111-4111-8111-111111111111"],"note":"tentative admin"}')
[ "$eadm" = "403" ] && ok "RBAC: l'ADMIN n'escalade pas en lot (403)" || ko "RBAC escalade lot admin ($eadm)"
# Compteur de la page Alertes : le superviseur compte ce qui lui est escaladé, l'analyste ce qui est ouvert.
cnt_of(){ curl -s -b "$1" "$F/api/backend/alerts/campaigns" | python3 -c "import sys,json;print(next(c['openAlerts'] for c in json.load(sys.stdin) if c['id']=='$CID'))"; }
n_esc=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts?status=ESCALATED" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')
n_open=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts?status=OPEN" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')
[ "$(cnt_of /tmp/sup.txt)" = "$n_esc" ] && [ "$(cnt_of /tmp/an.txt)" = "$n_open" ] && ok "Compteur d'alertes: superviseur = escaladées ($n_esc), analyste = ouvertes ($n_open)" || ko "Compteur d'alertes par rôle (sup=$(cnt_of /tmp/sup.txt)/$n_esc, an=$(cnt_of /tmp/an.txt)/$n_open)"
# Séparation des tâches sur les alertes : celui qui escalade ne clôture pas.
AID2=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c 'import sys,json;a=[x for x in json.load(sys.stdin) if x["status"]=="OPEN"];print(a[0]["id"] if a else "")')
if [ -n "$AID2" ]; then
  curl -s -o /dev/null -b /tmp/sup.txt -X POST "$F/api/backend/alerts/$AID2/escalate" -H "Content-Type: application/json" -d '{"note":"A verifier."}'
  self=$(curl -s -b /tmp/sup.txt -X POST "$F/api/backend/alerts/$AID2/resolve" -H "Content-Type: application/json" -d '{"note":"cloture"}' | python3 -c 'import sys,json;print(json.load(sys.stdin).get("statusCode",""))')
  [ "$self" = "400" ] && ok "Séparation des tâches: l'escaladeur ne clôture pas son alerte (400)" || ko "Clôture de sa propre escalade ($self)"
else
  ko "Aucune alerte ouverte pour tester l'escalade"
fi
# Une alerte qualifiée ne doit pas être recréée à l'évaluation suivante, même
# si la condition reste vraie : sinon la décision humaine serait aussitôt
# doublée d'une nouvelle alerte ouverte sur la même cible.
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/alerts/run"
dup=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c '
import sys, json
alerts = json.load(sys.stdin)
q = [a for a in alerts if a["status"] == "FALSE_POSITIVE"]
if not q:
    print("perdue")
else:
    k = (q[0]["scope"], q[0]["targetId"], q[0].get("metric"))
    clones = [a for a in alerts
              if a["status"] == "OPEN"
              and (a["scope"], a["targetId"], a.get("metric")) == k]
    print("doublon" if clones else "ok")')
[ "$dup" = "ok" ] && ok "Alerte qualifiée non recréée au recalcul (décision humaine préservée)" || ko "Alerte qualifiée recréée ($dup)"
# Détail d'une alerte : lignes du registre à l'origine + recherche par référence.
ent=$(curl -s -b /tmp/an.txt "$F/api/backend/alerts/$AID/entries" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["total"])' 2>/dev/null)
awk "BEGIN{exit !($ent>0)}" 2>/dev/null && ok "Détail d'alerte: $ent ligne(s) du registre à l'origine" || ko "Détail d'alerte (total=$ent)"
eref=$(curl -s -b /tmp/an.txt "$F/api/backend/alerts/$AID/entries" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["entries"][0]["externalRef"] if d["entries"] else "")')
esearch=$(curl -s -b /tmp/an.txt "$F/api/backend/alerts/$AID/entries?ref=$eref" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["total"])')
[ "$esearch" = "1" ] && ok "Recherche par référence dans le détail d'alerte (1 ligne)" || ko "Recherche référence ($esearch)"
# Historisation des indicateurs : l'endpoint de série répond, et le calibrage
# adaptatif se replie sur le seuil fixe tant que l'historique est trop court.
hist=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/indicators/history?metric=autoMatchRate" | python3 -c 'import sys,json;d=json.load(sys.stdin);print("ok" if "points" in d and "stats" in d else "ko")')
[ "$hist" = "ok" ] && ok "Série temporelle des indicateurs exposée (courbes de tendance)" || ko "Endpoint history ($hist)"
arun=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X POST "$F/api/backend/campaigns/$CID/alerts/run")
[ "$arun" = "403" ] && ok "RBAC: ADMIN ne lance pas l'évaluation (403)" || ko "RBAC évaluation admin ($arun)"
arl=$(curl -s -b /tmp/adm.txt "$F/api/backend/admin/rules" | python3 -c 'import sys,json;print(any(r["key"]=="alerting.rules" for r in json.load(sys.stdin)))')
[ "$arl" = "True" ] && ok "Seuils paramétrables via Admin (RuleConfig alerting.rules)" || ko "alerting.rules absent"
# Notifications email : auto-créée par défaut (enabled=true, reminderHours=24),
# modifiable via le même endpoint générique — pas de nouveau contrôleur.
anl=$(curl -s -b /tmp/adm.txt "$F/api/backend/admin/rules" | python3 -c 'import sys,json;r=[x for x in json.load(sys.stdin) if x["key"]=="alerting.notifications"];print(r[0]["value"]["reminderHours"] if r else "")')
[ "$anl" = "24" ] && ok "Notifications: config par défaut créée (alerting.notifications, rappel 24h)" || ko "alerting.notifications ($anl)"
npatch=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.notifications" -H "Content-Type: application/json" -d '{"value":{"enabled":true,"reminderHours":24}}')
[ "$npatch" = "200" ] && ok "Notifications: config éditable (PATCH admin/rules)" || ko "PATCH alerting.notifications ($npatch)"
# Destinataires configurables par règle (recipientRoles) : persistance + valeur.
RULES_BACKUP=$(curl -s -b /tmp/adm.txt "$F/api/backend/admin/rules" | python3 -c "import sys,json;r=[x for x in json.load(sys.stdin) if x['key']=='alerting.rules'][0];print(json.dumps(r['value']))")
RULES_RECIP=$(echo "$RULES_BACKUP" | python3 -c "
import sys,json
v=json.load(sys.stdin)
for r in v:
    if r['metric']=='openDiscrepancies': r['recipientRoles']=['SUPERVISOR']
print(json.dumps(v))
")
curl -s -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.rules" -H "Content-Type: application/json" -d "{\"value\": $RULES_RECIP}" >/dev/null
saved=$(curl -s -b /tmp/adm.txt "$F/api/backend/admin/rules" | python3 -c "
import sys,json
r=[x for x in json.load(sys.stdin) if x['key']=='alerting.rules'][0]
rule=[x for x in r['value'] if x['metric']=='openDiscrepancies'][0]
print(rule.get('recipientRoles'))
")
[ "$saved" = "['SUPERVISOR']" ] && ok "Destinataires configurables par règle (recipientRoles persisté)" || ko "recipientRoles ($saved)"
# Règle ADAPTIVE avec seuil de repli inatteignable : sans historique
# suffisant, le repli s'applique, donc aucune alerte sur cette métrique.
# Les règles sont sauvegardées puis restaurées (ce test les remplace).
rules_backup=$(curl -s -b /tmp/adm.txt "$F/api/backend/admin/rules" | python3 -c 'import sys,json;print(json.dumps([r["value"] for r in json.load(sys.stdin) if r["key"]=="alerting.rules"][0]))')
curl -s -o /dev/null -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.rules" -H "Content-Type: application/json" \
  -d '{"value":[{"metric":"autoMatchRate","operator":"LT","threshold":0.001,"severity":"CRITICAL","mode":"ADAPTIVE","k":3,"minSamples":10}]}'
curl -s -o /dev/null -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID/alerts/run"
adapt=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID/alerts" | python3 -c '
import sys, json
alerts = json.load(sys.stdin)
print(len([a for a in alerts if a["status"] == "OPEN" and a.get("metric") == "autoMatchRate"]))')
[ "$adapt" = "0" ] && ok "Mode adaptatif: repli sur le seuil fixe si historique insuffisant" || ko "Repli adaptatif ($adapt alerte(s))"
curl -s -o /dev/null -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.rules" -H "Content-Type: application/json" -d "{\"value\":$rules_backup}"
# Bilan de qualification (RG-12) : l'alerte qualifiée FALSE_POSITIVE plus haut
# doit apparaître dans le bilan, avec un taux de faux positifs calculé.
qr=$(curl -s -b /tmp/sup.txt "$F/api/backend/alerts/qualification-report" | python3 -c '
import sys, json
rows = json.load(sys.stdin)
judged = [r for r in rows if r["judged"] > 0]
print("ok" if judged and all(r["falsePositiveRate"] is not None for r in judged) else "ko")')
[ "$qr" = "ok" ] && ok "Bilan de qualification par règle (RG-12: guide l'ajustement des seuils)" || ko "Bilan qualification ($qr)"
qra=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt "$F/api/backend/alerts/qualification-report")
[ "$qra" = "403" ] && ok "RBAC: analyste n'accède pas au bilan de qualification (403)" || ko "RBAC bilan ($qra)"
curl -s -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.rules" -H "Content-Type: application/json" -d "{\"value\": $RULES_BACKUP}" >/dev/null

echo "════════ 7. AUDIT (RG-13) ════════"
auditcount=$(curl -s -b /tmp/sup.txt "$F/api/backend/audit?limit=50" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))' 2>/dev/null)
awk "BEGIN{exit !($auditcount>0)}" && ok "Piste d'audit consultable (superviseur, $auditcount entrées)" || ko "Audit ($auditcount)"
an_audit=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/an.txt "$F/api/backend/audit")
[ "$an_audit" = "403" ] && ok "RBAC: analyste ne lit pas l'audit (403)" || ko "Audit analyste ($an_audit)"

echo "════════ 8. DASHBOARD ════════"
ds=$(curl -s -b /tmp/an.txt "$F/api/backend/dashboard/summary")
echo "$ds" | python3 -c 'import sys,json;d=json.load(sys.stdin);assert d["totals"]["campaigns"]>=1 and "volumeByPaymentMethod" in d' 2>/dev/null && ok "Dashboard summary (campagnes, volume par moyen de paiement)" || ko "Dashboard"

echo "════════ 9. VERSEMENTS PARTENAIRES (solde + alerte de retard) ════════"
# Pré-nettoyage (rejouabilité du script)
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E versements';" >/dev/null 2>&1
CID2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"E2E versements","type":"TRANSACTION_SETTLEMENT"}' | jq_get id)
SL2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/sources" -H "Content-Type: application/json" -d '{"label":"Transactions","kind":"CSV","side":"LEFT"}' | jq_get id)
SR2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/sources" -H "Content-Type: application/json" -d '{"label":"Reglements Orange Money","kind":"CSV","side":"RIGHT"}' | jq_get id)
printf 'ref;montant;date;canal\nTX-001;10000;2026-07-01;ECOMMERCE\nTX-002;20000;2026-07-02;ECOMMERCE\n' > /tmp/e2e_left.csv
printf 'ref;montant;date\nTX-001;9900;2026-07-01\nTX-002;19800;2026-07-02\n' > /tmp/e2e_right.csv
UL2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/sources/$SL2/upload" -F "file=@/tmp/e2e_left.csv")
UR2=$(curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/sources/$SR2/upload" -F "file=@/tmp/e2e_right.csv")
curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/batches/$(echo "$UL2" | jq_get batchId)/commit" >/dev/null
curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/batches/$(echo "$UR2" | jq_get batchId)/commit" >/dev/null
curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/match/run" -H "Content-Type: application/json" -d '{"mode":"GLOBAL"}' >/dev/null

due=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID2/settlements/balances" | python3 -c 'import sys,json;print(json.load(sys.stdin)[0]["due"])' 2>/dev/null)
[ "$due" = "29700" ] && ok "Solde partenaire : dû calculé (MATCHED+DISCREPANCY/FEES = 29700)" || ko "Solde partenaire dû ($due)"
pm=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID2/settlements/summary" | python3 -c 'import sys,json;b=json.load(sys.stdin)["byPaymentMethod"];print(",".join(c["paymentMethod"]+":"+c["due"]+":"+c["outstanding"] for c in b))' 2>/dev/null)
[ "$pm" = "Reglements Orange Money:29700:29700" ] && ok "Solde par moyen de paiement : une ligne par partenaire (dû 29700, reste 29700)" || ko "Solde par moyen de paiement ($pm)"

curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/sources/$SR2/settlements" -H "Content-Type: application/json" -d '{"amount":"9900","receivedAt":"2026-07-05T00:00:00.000Z","reference":"VIR-001"}' >/dev/null
outstanding=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID2/settlements/balances" | python3 -c 'import sys,json;print(json.load(sys.stdin)[0]["outstanding"])' 2>/dev/null)
[ "$outstanding" = "19800" ] && ok "Versement partiel saisi → reste à recevoir mis à jour (19800)" || ko "Reste à recevoir ($outstanding)"
# Carte du tableau de bord : versé cumulé face au reste à verser (cache vidé pour lire l'état courant).
docker exec reconciliation-redis sh -c "redis-cli --scan --pattern 'dashboard:summary:*' | xargs -r redis-cli DEL" >/dev/null 2>&1
dst=$(curl -s -b /tmp/an.txt "$F/api/backend/dashboard/summary" | python3 -c '
import sys, json
d = json.load(sys.stdin); s = d["settlements"]
due, rec, out = int(s["due"]), int(s["received"]), int(s["outstanding"])
ok_ = (rec >= 9900 and due >= 29700 and out == due - rec and 0 < s["rate"] <= 1
       and s["series"] and s["series"][-1]["received"] == s["received"]
       and "volumeByPaymentMethod" in d)
print("ok" if ok_ else "ko")' 2>/dev/null)
[ "$dst" = "ok" ] && ok "Tableau de bord: versements (dû, versé, reste, taux, courbe cumulée cohérents)" || ko "Dashboard versements ($dst)"

adm_receipt=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/adm.txt -X POST "$F/api/backend/campaigns/$CID2/sources/$SR2/settlements" -H "Content-Type: application/json" -d '{"amount":"1","receivedAt":"2026-07-05T00:00:00.000Z"}')
[ "$adm_receipt" = "403" ] && ok "RBAC: ADMIN ne saisit pas de versement (403)" || ko "RBAC versement ($adm_receipt)"

# Seuil de test abaissé à 0 pour déclencher l'alerte immédiatement (déterministe, sans attendre).
RULES_CUR=$(curl -s -b /tmp/adm.txt "$F/api/backend/admin/rules" | python3 -c "import sys,json;r=[x for x in json.load(sys.stdin) if x['key']=='alerting.rules'][0];print(json.dumps(r['value']))")
RULES_TEST=$(echo "$RULES_CUR" | python3 -c "import sys,json;v=json.load(sys.stdin);v=[r for r in v if r['metric']!='partnerOutstandingDays'];v.append({'metric':'partnerOutstandingDays','operator':'GT','threshold':0,'severity':'CRITICAL'});print(json.dumps(v))")
curl -s -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.rules" -H "Content-Type: application/json" -d "{\"value\": $RULES_TEST}" >/dev/null
curl -s -b /tmp/an.txt -X POST "$F/api/backend/campaigns/$CID2/alerts/run" >/dev/null
scope=$(curl -s -b /tmp/an.txt "$F/api/backend/campaigns/$CID2/alerts" | python3 -c "import sys,json;a=json.load(sys.stdin);print(next((x['scope'] for x in a if x['metric']=='partnerOutstandingDays'),''))" 2>/dev/null)
[ "$scope" = "SOURCE" ] && ok "Alerte de retard partenaire déclenchée (scope SOURCE)" || ko "Alerte retard partenaire (scope=$scope)"

# Restaure les règles telles qu'elles étaient avant le test (seuil de test à 0 retiré).
curl -s -b /tmp/adm.txt -X PATCH "$F/api/backend/admin/rules/alerting.rules" -H "Content-Type: application/json" -d "{\"value\": $RULES_CUR}" >/dev/null
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name='E2E versements';" >/dev/null 2>&1
rm -f /tmp/e2e_left.csv /tmp/e2e_right.csv /tmp/e2e_tx_pm.csv

echo "════════ 10. MULTI-STRUCTURES (isolation) ════════"
# Pré-nettoyage (rejouabilité du script)
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"RuleConfig\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"AuditLog\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"User\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"Organization\" WHERE name='E2E Structure';" >/dev/null 2>&1
REG=$(curl -s -c /tmp/e2eorg.txt -X POST $F/api/auth/register -H "Content-Type: application/json" -d '{"organizationName":"E2E Structure","fullName":"E2E Admin","email":"admin@e2e-org.test","password":"Password123!"}')
role=$(echo "$REG" | python3 -c 'import sys,json;print(json.load(sys.stdin)["user"]["role"])' 2>/dev/null)
[ "$role" = "ADMIN" ] && ok "Inscription structure → créateur ADMIN" || ko "Inscription structure ($role)"
nusers=$(curl -s -b /tmp/e2eorg.txt "$F/api/backend/admin/users" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')
[ "$nusers" = "1" ] && ok "Admin ne voit que les utilisateurs de SA structure (1)" || ko "Cloisonnement utilisateurs ($nusers)"
ncamp=$(curl -s -b /tmp/e2eorg.txt "$F/api/backend/campaigns" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')
[ "$ncamp" = "0" ] && ok "Nouvelle structure : 0 campagne visible (isolation)" || ko "Cloisonnement campagnes ($ncamp)"

echo "════════ 10b. MOT DE PASSE TEMPORAIRE & PREMIÈRE CONNEXION ════════"
# L'adresse en .test n'est jamais routée : le service d'email l'écarte, aucun
# envoi réel n'est tenté (emailSent=false attendu ici).
NU=$(curl -s -b /tmp/e2eorg.txt -X POST "$F/api/backend/admin/users" -H "Content-Type: application/json" -d '{"email":"analyste@e2e-org.test","fullName":"E2E Analyste","role":"ANALYST"}')
NUID=$(echo "$NU" | jq_get id)
[ -n "$NUID" ] && ok "Création d'un utilisateur sans mot de passe saisi par l'admin" || ko "Création utilisateur ($NU)"
[ "$(echo "$NU" | python3 -c 'import sys,json;d=json.load(sys.stdin);print("passwordHash" in d or "password" in d)')" = "False" ] && ok "La réponse ne contient aucun mot de passe" || ko "Fuite de mot de passe dans la réponse"
[ "$(echo "$NU" | jq_get emailSent)" = "False" ] && ok "Email non envoyé vers un domaine réservé (.test) : signalé par emailSent=false" || ko "emailSent ($NU)"
flag=$(docker exec postgres-container psql -U reconciliation -d reconciliation -Atc "SELECT \"mustChangePassword\" FROM \"User\" WHERE email='analyste@e2e-org.test'")
[ "$flag" = "t" ] && ok "Compte créé avec mustChangePassword=true" || ko "Drapeau mustChangePassword ($flag)"
# Mot de passe connu pour la suite (copie du hash de l'admin e2e : Password123!).
docker exec postgres-container psql -U reconciliation -d reconciliation -c "UPDATE \"User\" SET \"passwordHash\" = (SELECT \"passwordHash\" FROM \"User\" WHERE email='admin@e2e-org.test') WHERE email='analyste@e2e-org.test'" >/dev/null 2>&1
LG=$(curl -s -c /tmp/e2enew.txt -X POST $F/api/auth/login -H "Content-Type: application/json" -d '{"email":"analyste@e2e-org.test","password":"Password123!"}')
[ "$(echo "$LG" | python3 -c 'import sys,json;print(json.load(sys.stdin)["user"]["mustChangePassword"])')" = "True" ] && ok "Connexion: le profil signale le changement obligatoire" || ko "Login mustChangePassword ($LG)"

# Tant que le mot de passe n'est pas changé : tout est bloqué sauf profil / changement / déconnexion.
blk=$(curl -s -b /tmp/e2enew.txt "$F/api/backend/campaigns")
[ "$(echo "$blk" | jq_get code)" = "PASSWORD_CHANGE_REQUIRED" ] && ok "Action bloquée (403 PASSWORD_CHANGE_REQUIRED) avant le changement" || ko "Blocage avant changement ($blk)"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt -X POST "$F/api/backend/campaigns" -H "Content-Type: application/json" -d '{"name":"x","type":"TRANSACTION_SETTLEMENT"}')" = "403" ] && ok "Création de campagne bloquée avant le changement" || ko "Écriture non bloquée"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt "$F/api/backend/auth/me")" = "200" ] && ok "Profil (/auth/me) reste accessible" || ko "/auth/me bloqué"

# Changement : mauvais ancien, nouveau identique, trop court, puis succès.
cp(){ curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt -X POST "$F/api/backend/auth/change-password" -H "Content-Type: application/json" -d "$1"; }
[ "$(cp '{"currentPassword":"FAUX-FAUX","newPassword":"NouveauMdp#2026"}')" = "400" ] && ok "Changement refusé si l'ancien mot de passe est faux (400)" || ko "Ancien mdp faux"
[ "$(cp '{"currentPassword":"Password123!","newPassword":"Password123!"}')" = "400" ] && ok "Changement refusé si le nouveau est identique (400)" || ko "Nouveau identique"
[ "$(cp '{"currentPassword":"Password123!","newPassword":"court"}')" = "400" ] && ok "Changement refusé si le nouveau fait moins de 8 caractères (400)" || ko "Nouveau trop court"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt "$F/api/backend/campaigns")" = "403" ] && ok "Toujours bloqué après les tentatives refusées" || ko "Déblocage indu"
[ "$(cp '{"currentPassword":"Password123!","newPassword":"NouveauMdp#2026"}')" = "200" ] && ok "Changement accepté avec le bon mot de passe temporaire" || ko "Changement refusé"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt "$F/api/backend/campaigns")" = "200" ] && ok "Après le changement : accès débloqué (200), sans reconnexion" || ko "Pas débloqué"
flag2=$(docker exec postgres-container psql -U reconciliation -d reconciliation -Atc "SELECT \"mustChangePassword\" FROM \"User\" WHERE email='analyste@e2e-org.test'")
[ "$flag2" = "f" ] && ok "mustChangePassword repassé à false" || ko "Drapeau non levé ($flag2)"
[ "$(curl -s -o /dev/null -w '%{http_code}' $F/api/auth/login -X POST -H "Content-Type: application/json" -d '{"email":"analyste@e2e-org.test","password":"Password123!"}')" = "401" ] && ok "L'ancien mot de passe temporaire ne fonctionne plus (401)" || ko "Ancien mdp encore valide"
[ "$(curl -s -o /dev/null -w '%{http_code}' $F/api/auth/login -X POST -H "Content-Type: application/json" -d '{"email":"analyste@e2e-org.test","password":"NouveauMdp#2026"}')" = "200" ] && ok "Connexion avec le nouveau mot de passe (200)" || ko "Login nouveau mdp"

# Renvoi d'accès : nouveau temporaire, changement de nouveau obligatoire ; pas sur soi-même.
SELF=$(curl -s -b /tmp/e2eorg.txt "$F/api/backend/auth/me" | jq_get userId)
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2eorg.txt -X POST "$F/api/backend/admin/users/$SELF/reset-access")" = "400" ] && ok "Un admin ne réinitialise pas son propre accès (400)" || ko "Reset sur soi-même"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt -X POST "$F/api/backend/admin/users/$NUID/reset-access")" = "403" ] && ok "Un analyste ne peut pas renvoyer un accès (403)" || ko "RBAC reset-access"
RS=$(curl -s -b /tmp/e2eorg.txt -X POST "$F/api/backend/admin/users/$NUID/reset-access")
[ "$(echo "$RS" | jq_get id)" = "$NUID" ] && ok "Renvoi d'accès par l'admin" || ko "Reset-access ($RS)"
[ "$(docker exec postgres-container psql -U reconciliation -d reconciliation -Atc "SELECT \"mustChangePassword\" FROM \"User\" WHERE email='analyste@e2e-org.test'")" = "t" ] && ok "Après renvoi : changement de nouveau obligatoire" || ko "Drapeau après reset"
[ "$(curl -s -o /dev/null -w '%{http_code}' $F/api/auth/login -X POST -H "Content-Type: application/json" -d '{"email":"analyste@e2e-org.test","password":"NouveauMdp#2026"}')" = "401" ] && ok "Après renvoi : l'ancien mot de passe est invalidé (401)" || ko "Ancien mdp encore valide après reset"

# Un compte désactivé perd l'accès tout de suite, sans attendre l'expiration du jeton.
docker exec postgres-container psql -U reconciliation -d reconciliation -c "UPDATE \"User\" SET \"passwordHash\" = (SELECT \"passwordHash\" FROM \"User\" WHERE email='admin@e2e-org.test'), \"mustChangePassword\"=false WHERE email='analyste@e2e-org.test'" >/dev/null 2>&1
curl -s -o /dev/null -c /tmp/e2enew.txt -X POST $F/api/auth/login -H "Content-Type: application/json" -d '{"email":"analyste@e2e-org.test","password":"Password123!"}'
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt "$F/api/backend/campaigns")" = "200" ] && ok "Compte actif : accès normal" || ko "Accès compte actif"
curl -s -o /dev/null -b /tmp/e2eorg.txt -X POST "$F/api/backend/admin/users/$NUID/deactivate"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/e2enew.txt "$F/api/backend/campaigns")" = "401" ] && ok "Compte désactivé : jeton refusé immédiatement (401)" || ko "Jeton encore valide après désactivation"
rm -f /tmp/e2enew.txt

echo "════════ NETTOYAGE ════════"
docker exec postgres-container psql -U reconciliation -d reconciliation -c "DELETE FROM \"Campaign\" WHERE name IN ('E2E demo', 'E2E garde-fou alertes', 'E2E arbitrage', 'E2E remboursement'); DELETE FROM \"RuleConfig\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"AuditLog\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"User\" WHERE \"organizationId\" IN (SELECT id FROM \"Organization\" WHERE name='E2E Structure'); DELETE FROM \"Organization\" WHERE name='E2E Structure';" >/dev/null 2>&1
echo "  (campagne E2E + structure E2E purgées)"

echo ""
echo "════════════════════════════════════════"
echo "  RÉSULTAT : $pass réussis, $fail échoués"
echo "════════════════════════════════════════"
