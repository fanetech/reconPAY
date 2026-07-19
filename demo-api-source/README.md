# demo-api-source

Mini-serveur Node (sans dépendance) qui sert des transactions et règlements
en JSON, avec filtrage par plage de dates — à utiliser comme source
**API externe** dans la plateforme de réconciliation, pour démontrer/tester
l'import planifié à intervalle régulier.

## Démarrage

```bash
cd demo-api-source
node server.js          # port 8090 par défaut
# ou : PORT=9000 node server.js
```

## Données

Fichiers CSV dans `data/` :
- `data/transactions.csv` — colonnes `ref;montant;date_operation;canal;marchand`
- `data/reglements.csv` — colonnes `reference;montant;date_reglement;canal`

Remplacez ces fichiers par vos propres exports pour changer le jeu de données
(le serveur les relit à chaque requête, pas besoin de redémarrer).

## Endpoints

| Route | Description |
|---|---|
| `GET /health` | Ping. |
| `GET /transactions?from=YYYY-MM-DD&to=YYYY-MM-DD` | Transactions (côté LEFT), `from`/`to` optionnels. |
| `GET /reglements?from=YYYY-MM-DD&to=YYYY-MM-DD` | Règlements (côté RIGHT), `from`/`to` optionnels. |

Réponse : `{ "dataset": "...", "from": ..., "to": ..., "count": N, "data": [...] }`.

## Utilisation dans la plateforme

Créer une source de type **API externe** :

- **URL** : `http://localhost:8090/transactions` (ou `/reglements` pour le côté droit)
- **Chemin JSON vers le tableau** : `data`
- **Fenêtre de dates** (onglet planification de la source) : active l'injection
  automatique de `from`/`to` à chaque cycle d'auto-import.

Si le backend tourne dans Docker, utilisez `http://host.docker.internal:8090/...`
au lieu de `localhost`.
