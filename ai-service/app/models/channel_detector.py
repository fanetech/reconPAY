"""
Détecteur d'anomalies de canal par analyse de série temporelle.

Approche interprétable (esprit du cahier : simple + interprétable > complexe) :
on estime une bande de normalité (médiane ± k·MAD, robuste aux valeurs
extrêmes) sur l'historique de la série, et on évalue le dernier point.
Le résidu normalisé (z-score robuste) donne le score et la criticité.

Ce détecteur est stateless par requête : la « normale » est calculée à partir
de la série fournie (hors dernier point), conformément à RG-10 (aucune écriture).
"""

from __future__ import annotations

import numpy as np

from app.schemas.detection import (
    ChannelDetectionRequest,
    ChannelDetectionResponse,
)

# Facteur reliant MAD à l'écart-type pour une loi normale.
_MAD_TO_STD = 1.4826


def _severity(z: float) -> str:
    az = abs(z)
    if az >= 4.0:
        return "CRITICAL"
    if az >= 3.0:
        return "WARNING"
    return "INFO"


def detect_channel(req: ChannelDetectionRequest) -> ChannelDetectionResponse:
    values = np.array([p.value for p in req.series], dtype=float)

    if values.size < 5:
        # Pas assez d'historique pour conclure.
        observed = float(values[-1]) if values.size else 0.0
        return ChannelDetectionResponse(
            channel_code=req.channel_code,
            metric=req.metric,
            is_anomaly=False,
            severity="INFO",
            score=0.0,
            observed=observed,
            expected=observed,
            lower=observed,
            upper=observed,
            explanation="Historique insuffisant pour la détection.",
        )

    observed = float(values[-1])
    history = values[:-1]

    median = float(np.median(history))
    mad = float(np.median(np.abs(history - median)))
    std = mad * _MAD_TO_STD
    if std == 0.0:
        std = float(np.std(history)) or 1.0

    z = (observed - median) / std
    k = 3.0  # seuil de la bande de normalité
    lower = median - k * std
    upper = median + k * std
    is_anomaly = observed < lower or observed > upper

    direction = "chute" if z < 0 else "hausse"
    explanation = (
        f"{req.metric} observé={observed:.0f}, attendu≈{median:.0f} "
        f"(bande [{lower:.0f}; {upper:.0f}]). "
        + (
            f"Anomalie: {direction} significative (z={z:.1f})."
            if is_anomaly
            else "Dans la normale."
        )
    )

    return ChannelDetectionResponse(
        channel_code=req.channel_code,
        metric=req.metric,
        is_anomaly=is_anomaly,
        severity=_severity(z) if is_anomaly else "INFO",
        score=round(float(z), 3),
        observed=observed,
        expected=round(median, 2),
        lower=round(lower, 2),
        upper=round(upper, 2),
        explanation=explanation,
    )
