# Scénario de démonstration — Soutenance reconPAY

**Durée : 5 min 30** (version courte à 4 min en fin de document), dans une soutenance de 15 minutes.
**Données** : `soutenance/data/for_demo/` (collecte FASO ARZEKA, octobre 2026).
Les chiffres ci-dessous ont été relevés en rejouant l'import et le rapprochement par l'API sur une campagne neuve. **Les clics à l'écran (remboursement, versements) n'ont pas été répétés en conditions réelles : à jouer une fois en entier avant le jour J.**

## Les 5 messages à faire passer

1. **Automatisation** : trois partenaires, trois formats, un rapprochement.
2. **Explicabilité** : chaque écart a un type et une raison.
3. **L'humain décide** : séparation des tâches entre analyste et superviseur.
4. **L'enjeu financier** : rembourser un client, suivre ce que les partenaires versent.
5. **Pilotage** : alertes, tableau de bord, audit.

## Les 4 fichiers

| Source à créer | Côté | Fichier | Lignes |
|---|---|---|---|
| Transactions FASO ARZEKA | Gauche | `FASO_ARZEKA_Transactions_Oct2026.csv` | 58 |
| Orange Money | Droite | `Reglement_Orange_Money_Oct2026.csv` | 20 |
| Moov Money | Droite | `Reglement_Moov_Money_Oct2026.csv` | 20 |
| Wave | Droite | `Reglement_Wave_Oct2026.csv` | 18 |

**Une source par partenaire.** Une source retient le format de son premier fichier : charger Moov dans la source Orange rejette toutes les lignes. **Le nom de la source devient le nom du moyen de paiement** dans l'onglet Versements : l'appeler « Orange Money », « Moov Money », « Wave ».

## Résultats attendus

**96 lignes rapprochées sur 116 (82,8 %), 13 écarts :** le taux compte les lignes des deux côtés (58 transactions + 58 règlements).

| Type | Nombre |
|---|---|
| Manquant partenaire | 4 |
| Délai | 3 |
| Frais (200 FCFA) | 2 |
| Doublon | 2 |
| Manquant interne | 2 |

**Alerte principale** : CRITIQUE, « Taux d'échec du moyen de paiement Moov Money à 22,7 % (> seuil 20 %) ». Deux avertissements l'accompagnent : Orange Money à 20 % et Wave à 12,5 % (seuil 10 %). Le taux se mesure par moyen de paiement, pas par canal.

**Dû aux partenaires (versements)** : 1 003 835 FCFA au total.

| Moyen de paiement | Dû |
|---|---:|
| Moov Money | 411 975 FCFA |
| Wave | 314 615 FCFA |
| Orange Money | 277 245 FCFA |

---

## Préparation (avant d'entrer en salle)

1. Démarrer : `docker start postgres-container`, puis `cd infra && docker compose --env-file .env up -d`. Si Compose affiche « backend is unhealthy » juste après le démarrage de PostgreSQL, attendre 30 secondes : le backend passe tout seul en « healthy ».
2. Deux fenêtres : `analyst@demo.local` (normale) et `supervisor@demo.local` (privée). Mot de passe `Password123!`.
3. En analyste : **Nouvelle campagne** « Mobile money — Octobre 2026 », type Transaction ↔ Règlement.
4. **Ajouter une source** quatre fois, selon le tableau ci-dessus (type CSV).
5. Charger **uniquement** le fichier des transactions : **Charger en attente**, puis **Valider le chargement**. Laisser les trois sources partenaires vides (aucune alerte ne peut se déclencher tant qu'un côté est vide).
6. En administrateur (`admin@demo.local`), **Administration → Règles** : retirer les règles « Retard de versement partenaire (jours) » (7 et 15 jours) **et cliquer sur « Enregistrer les règles »**, le bouton en bas du bloc, puis attendre le toast vert « Règles enregistrées. ». La corbeille ne retire la règle qu'à l'écran. Les données datant d'octobre, ces règles déclencheraient des alertes CRITIQUES qui cacheraient la principale. L'onglet Versements affichera quand même le badge « Retard de N j ».
7. **Ne pas lancer la suite de tests (`docs/e2e-check.sh`) après cette étape** : elle remet les règles d'alerte de `Structure Démo` à leur état d'origine. Vérifier juste avant la salle que les règles de retard sont toujours absentes.
8. Poser les trois fichiers partenaires dans un dossier ouvert. Zoom du navigateur à 125 %, notifications coupées.
9. Garder une vidéo de la démo en secours.

---

## 1. Import et rapprochement — 1 min 15

| Action (analyste) | À montrer |
|---|---|
| Onglet **Sources** : charger le fichier Orange, **Charger en attente** | Aperçu avant chargement, colonnes reconnues automatiquement |
| **Valider le chargement** → **Valider** dans la fenêtre de confirmation | 20 lignes, toast « Chargement validé. » |
| Charger et valider Moov, puis Wave | Formats et dates différents, tous reconnus |
| Onglet **Rapprochement** → **Lancer le rapprochement** | 82,8 %, 96 rapprochées, 13 écarts |
| Sous-onglet **Traitement des écarts** | Les 5 types ; un écart Délai avec sa raison (« Hors fenêtre : 4 jours (max 2) ») |

**À dire** : « Trois partenaires, trois formats. Le système compare la référence, le montant puis la date, et classe chaque écart avec sa raison. Il ne corrige rien. »

*Si on te le demande* : recharger le fichier Wave affiche « 18 déjà chargées (ignorées) ».

## 2. Traitement et séparation des tâches — 1 min 15

| Fenêtre | Action (sous-onglet **Traitement des écarts**) | À montrer |
|---|---|---|
| Analyste | Un écart Délai → **Valider le délai** | Passe « À valider » en un clic |
| Analyste | Un écart Frais → **Prendre en charge** → **Proposer un ajustement** : 200, « Commission opérateur supérieure au barème. » | Passe « À valider » |
| Superviseur | Onglet **À valider** → **Valider l'ajustement** sur l'écart Frais → **Valider** dans la fenêtre de confirmation | Passe « Résolu » |
| Superviseur | Second écart Frais : **Prendre en charge** → **Proposer un ajustement** → **Envoyer en validation** | La proposition passe « À valider », mais **aucun bouton de validation** n'apparaît. À la place : « Vous avez proposé cet ajustement : un autre superviseur doit le valider. » |

**À dire** : « Un ajustement de montant passe par deux personnes. Le serveur refuse aussi si on contourne l'écran. »

## 3. Remboursement d'un client — 50 s

On garde l'écart **Manquant (partenaire)** `MV-261003-324345` (5 050 FCFA, Moov Money) : le client a été débité, Moov n'a rien réglé. C'est une ligne du moyen de paiement de l'alerte de l'étape 5.

| Fenêtre | Action | À montrer |
|---|---|---|
| Analyste | Ouvrir l'écart (recherche : `MV-261003-32`) → **Proposer un ajustement** → **Rembourser le client** | Le montant est prérempli (5 050) |
| Analyste | Choisir **Mobile money**, référence `RMB-DEMO-001`, justification « Client débité, aucun règlement reçu de Moov. » → **Envoyer en validation** | Badge « Remboursement à valider » |
| Superviseur | Onglet **À valider** → **Valider le remboursement** → **Valider** | Passe « Résolu » |
| Superviseur | Onglet **Remboursés** | Une ligne : « Remboursé · 5 050 FCFA · Mobile money · RMB-DEMO-001 » |

**À dire** : « La plateforme ne rembourse jamais elle-même : elle consigne un remboursement déjà fait, et un second regard le valide. Seuls les doublons et les règlements manquants ouvrent ce choix. »

## 4. Versements des partenaires — 50 s

| Action (analyste) | À montrer |
|---|---|
| Onglet **Versements** | Dû 1 003 835 FCFA, versé 0, une ligne par moyen de paiement (Moov, Wave, Orange). Le badge « Retard de N j » sur chaque partenaire |
| Carte **ORANGE MONEY** → **Saisir un versement** : 200 000, date du jour, référence `VIR-OM-001` → **Enregistrer** | Toast « Versement enregistré. » |
| Revenir sur le tableau | Orange : dû 277 245, versé 200 000, **reste 77 245**. Reste total de la campagne : 803 835 |

**À dire** : « Chaque partenaire règle pour son moyen de paiement, souvent en plusieurs tranches. La plateforme compare ce qu'il doit à ce qu'il a versé. Elle constate, elle ne relance pas toute seule. »

## 5. Alerte — 50 s

| Action (analyste) | À montrer |
|---|---|
| Onglet **Alertes** → **Évaluer les seuils** | Alerte CRITIQUE sur **Moov Money**, 22,7 % ; avertissements Orange Money (20 %) et Wave (12,5 %) |
| Ouvrir l'alerte | Règle, valeur observée, lignes concernées |
| **Voir les écarts du moyen de paiement Moov Money** | La liste s'ouvre filtrée sur ce moyen de paiement |
| Revenir et **Confirmer** l'alerte | Statut mis à jour |

D'autres alertes en avertissement apparaissent aussi (écarts ouverts, moyens de paiement au-dessus de 10 %). Rester sur la CRITIQUE.

**À dire** : « Moov Money dépasse 20 % d'écarts, Orange est à la limite et Wave reste sous 13 %. On mesure l'échec par moyen de paiement, parce que c'est lui qui dépend d'un partenaire. L'alerte dit pourquoi elle s'est déclenchée, et c'est l'analyste qui la qualifie. »

**Attention** : en direct, l'alerte utilise le **seuil fixe de 20 %**. Le seuil calculé à 13 % de ta diapositive demande un historique que cette campagne n'a pas. Présente-le comme un exemple distinct : « Avec un historique, le seuil se calcule canal par canal, comme sur la diapositive précédente. »

## 6. Tableau de bord et audit — 30 s

| Fenêtre | Action | À montrer |
|---|---|---|
| Superviseur | **Tableau de bord** | Carte **Remboursements** : 5 050 FCFA, 1 écart, répartition « Mobile money » |
| Superviseur | Menu **Audit** | La validation du remboursement et celle de l'ajustement, horodatées et attribuées |

Le tableau de bord garde ses chiffres environ 30 secondes. C'est pour cela qu'il passe en dernier : si la carte est vide, attendre quelques secondes et recharger.

**Conclusion** : « Le système a rapproché, classé et alerté. Les décisions, y compris financières, sont restées humaines, et tout est tracé. »

---

## Version courte : 4 minutes

- Charger Moov et Wave **avant** la salle ; ne montrer que le chargement d'Orange (étape 1 : 45 s).
- À l'étape 2, ne pas montrer la tentative d'auto-validation ; la raconter à l'oral.
- Garder les étapes 3 et 4 : ce sont les deux nouveautés.
- Étape 6 : garder la carte Remboursements, couper l'audit si le temps manque.

## À garder en réserve pour les questions

| Sujet | Où le montrer |
|---|---|
| Escalade et reprise d'arbitrage : un écart escaladé reste bloqué pour l'analyste, le superviseur le reprend | Écart → **Escalader** (analyste), puis **Reprendre l'arbitrage** (superviseur) |
| Un écart en cours appartient à son attributaire (« Pris en charge par … ») | Écart pris en charge par le superviseur, vu en analyste |
| Appariement manuel et liste des appariements effectués | Rapprochement → **Appariement manuel** |
| Actions en lot sur les écarts et les alertes | Cases à cocher dans les listes |
| Création d'un compte : mot de passe temporaire envoyé par email, changement obligatoire à la première connexion | Administration → Utilisateurs (l'envoi passe par le vrai relais SMTP : ne pas le jouer en direct) |
| Seuils adaptatifs et évaluation chiffrée | Diapositives |
| L'administrateur ne peut rien faire d'opérationnel (pas de campagne, pas d'écart) | Se connecter en admin : seules Administration et Audit y répondent |

## Entre deux répétitions

**Les écarts non traités passent à « Escaladé » au bout de 48 h** (règle RG-09) et perdent leurs boutons de traitement pour l'analyste. La campagne de la soutenance doit donc être créée, ou recréée, moins de 48 h avant.

Supprimer la campagne, puis refaire les étapes 3 à 5 de la préparation :

```bash
docker exec postgres-container psql -U reconciliation -d reconciliation \
  -c "DELETE FROM \"Campaign\" WHERE name = 'Mobile money — Octobre 2026';"
```

## Questions probables du jury

- **« Ces données sont-elles réelles ? »** C'est un jeu préparé pour la démonstration : filtré sur le mobile money, avec des écarts ajustés pour montrer chaque type.
- **« Et si on relance le rapprochement ? »** Les décisions humaines sont conservées ; seuls les écarts encore ouverts sont recalculés.
- **« Où est la traçabilité ? »** Menu **Audit**, en superviseur : chaque action est horodatée et attribuée.
- **« Qui rembourse le client ? »** Pas la plateforme : elle consigne un remboursement déjà effectué (mode, montant, référence) et un superviseur le valide.
- **« Pourquoi le retard de versement n'alerte pas ? »** Les règles existent et sont paramétrables ; elles ont été retirées pour la démo car les données datent d'octobre. Le badge de retard reste visible dans l'onglet Versements.
