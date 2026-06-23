# Fichiers d'exemple pour l'import

À charger depuis la page **Import** de la console (http://localhost:3000/import),
connecté en `analyst@demo.local` ou `supervisor@demo.local`.

## Procédure

1. **Transactions internes** → choisir le format, charger le fichier :
   - `transactions_banque.csv` (format **banque**)
   - `transactions_mobile_money.csv` (format **mobile money**)
2. **Règlements partenaires** → même principe :
   - `reglements_banque.csv` (format **banque**)
   - `reglements_mobile_money.csv` (format **mobile money**)
3. Cliquer **Réconcilier**.

## Écarts volontairement présents (pour la démonstration)

| Référence | Écart attendu |
|---|---|
| `BK-DEMO-0008` | Transaction sans règlement → **MISSING_PARTNER** |
| `STL-BK-DEMO-0099` | Règlement sans transaction → **MISSING_INTERNAL** |
| `BK-DEMO-0005` | Règlement 5 jours après (hors fenêtre) → **TIMING** |
| `MM-DEMO-0005` | Transaction mobile money sans règlement → **MISSING_PARTNER** |

Les autres lignes se rapprochent correctement (les frais/commissions sont des
frais structurels connus, ils ne créent pas d'écart de montant — RG-02).

## Idempotence

Recharger deux fois le même fichier ne crée pas de doublons : le rapport
indiquera « doublons ignorés ».
