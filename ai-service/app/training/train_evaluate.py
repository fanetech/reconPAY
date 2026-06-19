"""
Entraînement & évaluation des modèles de détection (livrable J4).

Reproductible (graines fixes). Génère l'artefact Isolation Forest et imprime
les métriques d'évaluation :
- Isolation Forest : précision / rappel sur un échantillon labellisé
  (marchands normaux vs marchands injectés atypiques).
- Détecteur canal : MAPE de la « normale » estimée vs valeurs réelles, et
  rappel sur des chutes de volume injectées.

Usage : python -m app.training.train_evaluate
"""

from __future__ import annotations

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import precision_score, recall_score

from app.models.channel_detector import detect_channel
from app.models.merchant_detector import _generate_training_data
from app.schemas.detection import ChannelDetectionRequest, ChannelPoint


def evaluate_merchant() -> None:
    rng = np.random.default_rng(7)
    x_norm = _generate_training_data(n=1500, seed=1)
    # Marchands atypiques : montant moyen et activité nocturne anormaux.
    n_anom = 80
    anom = np.column_stack(
        [
            rng.uniform(300, 700, n_anom),
            rng.uniform(60000, 120000, n_anom),
            rng.uniform(2, 20, n_anom),
            rng.uniform(0.6, 0.95, n_anom),
        ]
    )
    x = np.vstack([x_norm, anom])
    y_true = np.array([0] * len(x_norm) + [1] * n_anom)  # 1 = anomalie

    model = IsolationForest(n_estimators=200, contamination=0.05, random_state=42)
    model.fit(x_norm)
    pred = (model.predict(x) == -1).astype(int)

    print("=== Isolation Forest (marchands) ===")
    print(f"  précision : {precision_score(y_true, pred):.3f}")
    print(f"  rappel    : {recall_score(y_true, pred):.3f}")


def evaluate_channel() -> None:
    rng = np.random.default_rng(11)
    base = rng.normal(1000, 80, size=200).clip(0)  # volume horaire normal
    # Série normale : la "normale" estimée doit coller à la médiane.
    normal_series = [
        ChannelPoint(timestamp=str(i), value=float(v)) for i, v in enumerate(base)
    ]
    resp = detect_channel(
        ChannelDetectionRequest(
            channel_code="TPE", metric="volume", series=normal_series
        )
    )
    mape = abs(resp.observed - resp.expected) / max(resp.observed, 1e-9)

    # Rappel sur 50 chutes de volume injectées en dernier point.
    hits = 0
    trials = 50
    for _ in range(trials):
        hist = rng.normal(1000, 80, size=120).clip(0)
        drop = float(rng.uniform(0, 300))  # chute marquée
        series = [
            ChannelPoint(timestamp=str(i), value=float(v))
            for i, v in enumerate(hist)
        ] + [ChannelPoint(timestamp="last", value=drop)]
        r = detect_channel(
            ChannelDetectionRequest(
                channel_code="TPE", metric="volume", series=series
            )
        )
        if r.is_anomaly:
            hits += 1

    print("=== Détecteur canal (séries) ===")
    print(f"  MAPE (normale vs dernier point normal) : {mape * 100:.2f}%")
    print(f"  rappel sur chutes injectées            : {hits / trials:.3f}")


if __name__ == "__main__":
    evaluate_merchant()
    evaluate_channel()
    print("\nArtefact Isolation Forest généré au démarrage du service (lifespan).")
