# Service IA — Détection d'anomalies (Jalon J4)

Service Python/FastAPI exposant deux détecteurs. **Stateless, aucune écriture en
base** (RG-10) : il détecte et propose, l'humain qualifie et décide.

## Endpoints

| Méthode | Route | Modèle |
|---|---|---|
| `GET` | `/health` | liveness |
| `POST` | `/detect/channel` | série temporelle → résidu hors bande |
| `POST` | `/detect/merchant` | features → Isolation Forest |

> Le service n'est jamais exposé au front : seul le backend l'appelle (réseau
> Docker privé, cf. CLAUDE.md §3).

## Modèles

### Détection canal (`models/channel_detector.py`)
Approche interprétable : la « normale » est estimée par **médiane ± k·MAD**
(robuste aux extrêmes), le dernier point est évalué par z-score robuste. Renvoie
`is_anomaly`, `severity` (INFO/WARNING/CRITICAL), la bande `[lower; upper]` et une
explication. Choisi plutôt que Prophet : léger, sans état, suffisant pour des
chutes/hausses de volume (esprit « simple + interprétable » du cahier).

### Détection marchand (`models/merchant_detector.py`)
**Isolation Forest** (scikit-learn) sur `[volume, avg_amount, distinct_customers,
night_ratio]`. Entraîné **une seule fois au démarrage** (FastAPI `lifespan`) sur
un profil de marchands normaux et sérialisé dans `artifacts/merchant_iforest.joblib`
(rechargé s'il existe).

## Entraînement & évaluation (livrable mémoire)

```bash
python -m app.training.train_evaluate
```
Affiche précision/rappel (Isolation Forest) et MAPE + rappel sur chutes injectées
(détecteur canal).

## Démarrage local

```bash
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
