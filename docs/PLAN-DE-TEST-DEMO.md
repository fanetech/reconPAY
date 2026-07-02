# Plan de test & scénario de démonstration — Soutenance

> Plateforme de réconciliation par campagnes (+ indicateurs de pilotage et
> alertes par règles/seuils).
> Ce document est un script de démonstration pas-à-pas, à dérouler dans le
> navigateur. Durée estimée : **10–12 minutes**. Chaque étape indique le
> **résultat attendu** (à montrer au jury).

---

## 0. Préparation (avant la soutenance)

1. Démarrer la plateforme :
   ```bash
   cd infra
   docker compose --env-file .env up -d
   ```
2. Vérifier que les **4 conteneurs** sont `healthy` :
   ```bash
   docker compose --env-file .env ps
   ```
3. Avoir sous la main le dossier **`exemples-import/`** (fichiers CSV de démo).
4. Ouvrir le navigateur sur **http://localhost:3000**.

**Comptes de démonstration** (mot de passe `Password123!`) :
| Rôle | Email | Sert à montrer |
|---|---|---|
| Analyste | `analyst@demo.local` | opérations (import, rapprochement, qualification) |
| Superviseur | `supervisor@demo.local` | validation, audit |
| Administrateur | `admin@demo.local` | gestion utilisateurs/règles |

> ⚠️ Conseil démo : charger **une seule fois** chaque fichier (un double
> chargement crée des doublons et fausse le taux).

---

## 1. Authentification & rôles (1 min)

| Étape | Action | Résultat attendu |
|---|---|---|
| 1.1 | Se connecter en **analyste** | Arrivée sur le Tableau de bord ; menu **sans** « Administration » |
| 1.2 | (option) tenter un mauvais mot de passe | Message « Identifiants invalides » |

**À dire au jury** : authentification par JWT en cookie HttpOnly, 3 rôles (RBAC),
chaque rôle ne voit que ce qui le concerne (moindre privilège, RG-14).

---

## 2. Créer une campagne & ses règles (2 min)

| Étape | Action | Résultat attendu |
|---|---|---|
| 2.1 | Menu **Campagnes** → **Nouvelle campagne** | Formulaire |
| 2.2 | Nom « Démo soutenance », type **Transaction ↔ Règlement** → Créer | Page détail à onglets |
| 2.3 | Onglet **Règles** | Règles pré-remplies selon le type (tolérance, fenêtre 2j, `stripPrefixes: ["STL-"]`) |
| 2.4 | Déplier **« Que signifient ces règles ? »** | Explication de chaque règle |
| 2.5 | Modifier une valeur (ex. `dateWindow.days` → 3) → **Enregistrer** | « Règles enregistrées » |

**À dire** : les règles sont **paramétrables par campagne, sans toucher au code**
(ENF-15). Elles pilotent le moteur et cadrent les suggestions par similarité.

---

## 3. Importer les données (staging → validation) (2 min)

| Étape | Action | Résultat attendu |
|---|---|---|
| 3.1 | Onglet **Sources** → **Ajouter une source** : « Transactions », côté **Gauche**, **CSV** | Source créée |
| 3.2 | **Ajouter une source** : « Règlements », côté **Droite**, **CSV** | Source créée |
| 3.3 | Sur *Transactions* : choisir `transactions_banque.csv` → **Charger en attente** | Aperçu des lignes + colonnes mappées **automatiquement** |
| 3.4 | Observer la colonne **« Clé norm. »** | `STL-` retiré → clé alignée entre les deux côtés |
| 3.5 | **Valider le chargement** | Confirmation |
| 3.6 | Idem sur *Règlements* avec `reglements_banque.csv` → Charger → Valider | 8 + 8 lignes chargées |

**À dire** : zone de **staging** (on vérifie avant d'engager), **mapping de
colonnes** suggéré, **canevas pivot** unique qui accepte n'importe quel format
(CSV/Excel/SQL/API).

---

## 4. Lancer le rapprochement (2 min) — **le cœur du projet**

| Étape | Action | Résultat attendu |
|---|---|---|
| 4.1 | Onglet **Rapprochement** → mode **Global** → **Lancer** | **Taux 75 %**, **6 rapprochées**, **3 écarts** |
| 4.2 | Lire les écarts | **Délai** (BK-DEMO-0005), **Manquant (partenaire)** (BK-DEMO-0008), **Manquant (interne)** (STL-BK-DEMO-0099) |
| 4.3 | Relancer en mode **Catégorie : TPE** | Taux cohérent, recalcul propre (pas de 0 %) |

**À dire** : moteur déterministe (clé → montant avec tolérance de frais → fenêtre
de date), écarts **typés automatiquement**, traçabilité (chaque run est horodaté).

---

## 5. Suggestions, pilotage & alertes par seuils (3 min)

### 5.a — Suggestions par similarité (onglet **Rapprochement**)
| Étape | Action | Résultat attendu |
|---|---|---|
| 5.1 | **Générer les suggestions** sur les non-appariés | Paires proposées avec **score** et **explication** (références proches, montants identiques) |
| 5.2 | Confirmer une suggestion | La paire devient rapprochée |

**À dire** : sur des références **non identiques** que le moteur déterministe ne
peut pas rapprocher, le système **propose** un appariement scoré et expliqué
(similarité de Levenshtein + proximité de montant) ; l'humain **confirme**
(RG-10 : le système propose, l'humain décide).

### 5.b — Indicateurs de pilotage (onglet **Pilotage**)
| Étape | Action | Résultat attendu |
|---|---|---|
| 5.3 | Ouvrir l'onglet **Pilotage** | KPI : taux auto-match, écarts ouverts, latence, volumes et **taux d'échec par canal** |

**À dire** : indicateurs calculés en continu (cache Redis, rafraîchis ≤ 1 min),
par agrégation SQL directe — chaque valeur est vérifiable.

### 5.c — Alertes par seuils (onglet **Alertes**)
| Étape | Action | Résultat attendu |
|---|---|---|
| 5.4 | **Évaluer les seuils** | Alertes triées par criticité, chacune avec son **explication** (« Taux d'échec du canal X à 33 % (> seuil 20 %) ») |
| 5.5 | Qualifier une alerte en **Faux positif** | Statut mis à jour, carte estompée |
| 5.6 | (admin) Montrer **Administration → Règles** : `alerting.rules` | Seuils modifiables **sans code** |

**À dire** : moteur d'alertes **déterministe et explicable** — des règles
métrique/opérateur/seuil/criticité stockées en base (ENF-15), évaluées
périodiquement sur les indicateurs. La qualification guide l'ajustement des
seuils (RG-12). Aucune action automatique sur les transactions (RG-10).
L'apprentissage automatique est une **perspective d'évolution** (CLAUDE.md §12).

---

## 6. Validation par le superviseur & audit (1–2 min)

| Étape | Action | Résultat attendu |
|---|---|---|
| 6.1 | Se déconnecter, se reconnecter en **superviseur** | Le menu affiche **Audit** |
| 6.2 | Menu **Audit** | Journal horodaté de toutes les actions (qui, quoi, quand) |
| 6.3 | (rappel) en analyste, l'Audit est inaccessible | Séparation des rôles (RG-13/14) |

**À dire** : piste d'audit **inaltérable** (append-only), consultable seulement
par superviseur/admin.

---

## 7. Tableau de bord & rapports (1 min)

| Étape | Action | Résultat attendu |
|---|---|---|
| 7.1 | Menu **Tableau de bord** | KPI (campagnes, taux, écarts, alertes), volume par catégorie, alertes par criticité |
| 7.2 | Bouton **Excel** | Téléchargement du rapport |
| 7.3 | (superviseur) Bouton **PDF réglementaire** | Téléchargement (refusé à l'analyste, §7) |

---

## 8. Administration (option, 1 min — en **admin**)

| Étape | Action | Résultat attendu |
|---|---|---|
| 8.1 | Menu **Administration** → onglet utilisateurs | Liste, création, changement de rôle, désactivation |
| 8.2 | Onglet règles globales | Édition des seuils (RuleConfig) |

---

## Récapitulatif des règles de gestion démontrées

| Règle | Où la montrer |
|---|---|
| **RG-01→05** (matching : clé, frais, fenêtre, unicité) | étape 4 |
| **RG-10** (le système propose, l'humain décide) | étapes 5.a, 5.c |
| **RG-11** (alertes par criticité) | étape 5.4 |
| **RG-12** (qualification → ajustement des seuils) | étapes 5.5–5.6 |
| **RG-13/14** (audit, moindre privilège) | étape 6 |
| **ENF-15** (règles paramétrables sans code) | étape 2 |

---

## Annexe — Vérification automatique (pour soi, avant la soutenance)

Un script vérifie toute la chaîne en une commande (31 contrôles). Depuis la
racine du projet, la plateforme étant démarrée :

```bash
bash docs/e2e-check.sh
```
Résultat attendu : **31 réussis, 0 échoué**.
