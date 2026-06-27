"""
Détecteur d'anomalies marchand par Isolation Forest (scikit-learn).

Le modèle est entraîné une fois au démarrage sur un profil de marchands
« normaux » (généré de façon déterministe), puis chargé en mémoire. Si un
artefact `artifacts/merchant_iforest.joblib` existe, il est rechargé au lieu
d'être ré-entraîné (livrable mémoire J4).

Features : [volume, avg_amount, distinct_customers, night_ratio].
RG-10 : aucune écriture en base ; le service se contente de scorer.
"""

from __future__ import annotations

import os

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest

from app.schemas.detection import MerchantDetectionResponse, MerchantFeatures

_ARTIFACT_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "artifacts", "merchant_iforest.joblib"
)
_FEATURE_ORDER = ["volume", "avg_amount", "distinct_customers", "night_ratio"]


def _generate_training_data(n: int = 2000, seed: int = 42) -> np.ndarray:
    """Profil de marchands normaux (déterministe, reproductible)."""
    rng = np.random.default_rng(seed)
    volume = rng.gamma(shape=3.0, scale=40.0, size=n)  # ~120 tx/j
    avg_amount = rng.normal(15000, 4000, size=n).clip(500, None)
    customers = volume * rng.uniform(0.4, 0.9, size=n)
    night_ratio = rng.beta(1.5, 8.0, size=n)  # majoritairement diurne
    return np.column_stack([volume, avg_amount, customers, night_ratio])


class MerchantDetector:
    def __init__(self) -> None:
        self.model: IsolationForest | None = None

    def load_or_train(self) -> None:
        """Charge l'artefact s'il existe, sinon entraîne et le sérialise."""
        artifact = os.path.abspath(_ARTIFACT_PATH)
        if os.path.exists(artifact):
            self.model = joblib.load(artifact)
            return
        x = _generate_training_data()
        model = IsolationForest(
            n_estimators=200,
            contamination=0.05,
            random_state=42,
        )
        model.fit(x)
        self.model = model
        os.makedirs(os.path.dirname(artifact), exist_ok=True)
        joblib.dump(model, artifact)

    def retrain(
        self,
        normal_samples: list[list[float]],
        contamination: float = 0.05,
    ) -> int:
        """
        Réentraîne le modèle (RG-12) en ajoutant aux profils normaux de base les
        exemples fournis par le feedback humain — typiquement les FAUX POSITIFS
        ré-injectés comme « normaux » pour que l'IA ne les re-signale plus.
        Re-sérialise l'artefact et recharge le modèle à chaud.
        Retourne le nombre total d'exemples d'entraînement.
        """
        base = _generate_training_data()
        if normal_samples:
            extra = np.array(normal_samples, dtype=float)
            x = np.vstack([base, extra])
        else:
            x = base
        model = IsolationForest(
            n_estimators=200,
            contamination=max(0.005, min(0.2, contamination)),
            random_state=42,
        )
        model.fit(x)
        self.model = model
        artifact = os.path.abspath(_ARTIFACT_PATH)
        os.makedirs(os.path.dirname(artifact), exist_ok=True)
        joblib.dump(model, artifact)
        return int(x.shape[0])

    def detect(self, feats: MerchantFeatures) -> MerchantDetectionResponse:
        if self.model is None:
            self.load_or_train()
        assert self.model is not None

        x = np.array(
            [[getattr(feats, f) for f in _FEATURE_ORDER]], dtype=float
        )
        # decision_function : >0 normal, <0 anormal. score_samples : plus bas = plus atypique.
        raw = float(self.model.decision_function(x)[0])
        is_anomaly = bool(self.model.predict(x)[0] == -1)

        if not is_anomaly:
            severity = "INFO"
        elif raw < -0.15:
            severity = "CRITICAL"
        else:
            severity = "WARNING"

        reasons = []
        if feats.night_ratio > 0.5:
            reasons.append("forte activité nocturne")
        if feats.avg_amount > 40000:
            reasons.append("montant moyen élevé")
        if feats.volume > 400:
            reasons.append("volume inhabituel")
        explanation = (
            "Profil atypique (" + ", ".join(reasons) + ")."
            if is_anomaly
            else "Profil marchand dans la normale."
        )

        return MerchantDetectionResponse(
            merchant_id=feats.merchant_id,
            is_anomaly=is_anomaly,
            severity=severity,
            score=round(raw, 4),
            explanation=explanation,
        )


detector = MerchantDetector()
