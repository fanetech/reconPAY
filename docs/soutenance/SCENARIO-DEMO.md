# Scénario de démonstration — Soutenance reconPAY

**Durée : 4 minutes**, dans une soutenance de 15 minutes.
**Données** : `soutenance/data/for_demo/` (collecte FASO ARZEKA, octobre 2026).
Les chiffres ci-dessous ont été obtenus en jouant le parcours par l'API de l'application. Les clics à l'écran restent à répéter.

## Les 4 fichiers

| Source à créer | Côté | Fichier | Lignes |
|---|---|---|---|
| Transactions FASO ARZEKA | Gauche | `FASO_ARZEKA_Transactions_Oct2026.csv` | 58 |
| Orange Money | Droite | `Reglement_Orange_Money_Oct2026.csv` | 20 |
| Moov Money | Droite | `Reglement_Moov_Money_Oct2026.csv` | 20 |
| Wave | Droite | `Reglement_Wave_Oct2026.csv` | 18 |

**Une source par partenaire.** Une source retient le format de son premier fichier : charger Moov dans la source Orange rejette toutes les lignes.

## Résultats attendus

**96 lignes rapprochées sur 116 (82,8 %), 13 écarts :** le taux compte les lignes des deux côtés (58 transactions + 58 règlements), pas les seules transactions.

| Type | Nombre |
|---|---|
| Manquant partenaire | 4 |
| Délai | 3 |
| Frais (200 FCFA) | 2 |
| Doublon | 2 |
| Manquant interne | 2 |

**Alerte principale** : CRITIQUE, « Taux d'échec du canal Application Mobile à 40 % (> seuil 20 %) ».

---

## Préparation (avant d'entrer en salle)

1. Démarrer : `docker start postgres-container`, puis `cd infra && docker compose --env-file .env up -d`.
2. Deux fenêtres : `analyst@demo.local` (normale) et `supervisor@demo.local` (privée). Mot de passe `Password123!`.
3. En analyste : **Nouvelle campagne** « Mobile money — Octobre 2026 », type Transaction ↔ Règlement.
4. **Ajouter une source** quatre fois, selon le tableau ci-dessus (type CSV).
5. Charger **uniquement** le fichier des transactions : **Charger en attente**, puis **Valider le chargement**. Laisser les trois sources partenaires vides (aucune alerte ne peut se déclencher tant qu'un côté est vide).
6. En administrateur (`admin@demo.local`), **Administration → Règles** : retirer les deux règles « Retard de versement partenaire (jours) ». Les données datant d'octobre, elles déclencheraient trois alertes CRITIQUES qui cacheraient la principale.
7. Poser les trois fichiers partenaires dans un dossier ouvert. Zoom du navigateur à 125 %, notifications coupées.
8. Garder une vidéo de la démo en secours.

---

## 1. Import et rapprochement — 1 min 30

| Action (analyste) | À montrer |
|---|---|
| Onglet **Sources** : charger le fichier Orange, **Charger en attente** | Aperçu avant chargement, colonnes reconnues automatiquement |
| **Valider le chargement** → **Valider** dans la fenêtre de confirmation | 20 lignes |
| Charger et valider Moov, puis Wave | Formats et dates différents, tous reconnus |
| Onglet **Rapprochement** → **Lancer le rapprochement** | 82,8 %, 96 rapprochées, 13 écarts |
| Sous-onglet **Écarts détectés** | Les 5 types ; un écart Délai avec sa raison (« Hors fenêtre : 4 jours (max 2) ») |

**À dire** : « Trois partenaires, trois formats. Le système compare la référence, le montant puis la date, et classe chaque écart avec sa raison. Il ne corrige rien. »

*Si on te le demande* : recharger le fichier Wave affiche « 18 déjà chargées (ignorées) ».

## 2. Traitement et séparation des tâches — 1 min 30

| Fenêtre | Action (sous-onglet **Traitement des écarts**) | À montrer |
|---|---|---|
| Analyste | Un écart Délai → **Valider le délai** | Passe « À valider » en un clic |
| Analyste | Un écart Frais → **Prendre en charge** → **Proposer un ajustement** : 200, « Commission opérateur supérieure au barème. » | Passe « À valider » |
| Superviseur | Onglet **À valider** → **Valider l'ajustement** sur l'écart Frais → **Valider** dans la fenêtre de confirmation | Passe « Résolu » |
| Superviseur | Second écart Frais : **Prendre en charge** → **Proposer un ajustement** → **Envoyer en validation** | La proposition est acceptée et passe « À valider », mais **aucun bouton de validation** n'apparaît. À la place : « Vous avez proposé cet ajustement : un autre superviseur doit le valider. » |

**À dire** : « Un ajustement de montant passe par deux personnes. Le serveur refuse aussi si on contourne l'écran. »

## 3. Alerte — 1 min

| Action (analyste) | À montrer |
|---|---|
| Onglet **Alertes** → **Évaluer les seuils** | Alerte CRITIQUE sur **Application Mobile**, 40 % |
| Ouvrir l'alerte | Règle, valeur observée, lignes concernées |
| **Voir les écarts du canal Application Mobile** | La liste s'ouvre filtrée sur ce canal |
| Revenir et **Confirmer** l'alerte | Statut mis à jour |

D'autres alertes en avertissement apparaissent aussi (écarts ouverts, canaux au-dessus de 10 %). Rester sur la CRITIQUE.

**À dire** : « Ce canal est à 40 % d'écarts alors que les autres restent sous 15 %. L'alerte dit pourquoi elle s'est déclenchée, et c'est l'analyste qui la qualifie. »

**Attention** : en direct, l'alerte utilise le **seuil fixe de 20 %**. Le seuil calculé à 13 % de ta diapositive demande un historique que cette campagne n'a pas. Présente-le comme un exemple distinct : « Avec un historique, le seuil se calcule canal par canal, comme sur la diapositive précédente. »

**Conclusion** : « Le système a rapproché, classé et alerté. Les décisions sont restées humaines. »

---

## Entre deux répétitions

**Les écarts non traités passent à « Escaladé » au bout de 48 h** (règle RG-09) et perdent leurs boutons de traitement. La campagne de la soutenance doit donc être créée, ou recréée, moins de 48 h avant.

Supprimer la campagne, puis refaire les étapes 3 à 5 de la préparation :

```bash
docker exec postgres-container psql -U reconciliation -d reconciliation \
  -c "DELETE FROM \"Campaign\" WHERE name = 'Mobile money — Octobre 2026';"
```

## Questions probables du jury

- **« Ces données sont-elles réelles ? »** C'est un jeu préparé pour la démonstration : filtré sur le mobile money, avec des écarts ajustés pour montrer chaque type.
- **« Et si on relance le rapprochement ? »** Les décisions humaines sont conservées ; seuls les écarts encore ouverts sont recalculés.
- **« Où est la traçabilité ? »** Menu **Audit**, en superviseur : chaque action est horodatée et attribuée.
