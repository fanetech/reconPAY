"""Schémas d'entrée/sortie des endpoints de détection (pydantic)."""

from typing import Literal

from pydantic import BaseModel, Field

Severity = Literal["INFO", "WARNING", "CRITICAL"]


# ───────────────────────── Détection canal (série temporelle) ─────────────────────────


class ChannelPoint(BaseModel):
    """Un point de la série agrégée d'un canal (ex. volume par heure)."""

    timestamp: str
    value: float


class ChannelDetectionRequest(BaseModel):
    channel_code: str
    metric: str = "volume"
    series: list[ChannelPoint] = Field(default_factory=list)


class ChannelDetectionResponse(BaseModel):
    channel_code: str
    metric: str
    is_anomaly: bool
    severity: Severity
    score: float = Field(description="Écart normalisé (z-score) du dernier point.")
    observed: float
    expected: float
    lower: float
    upper: float
    explanation: str


# ───────────────────────── Détection marchand (Isolation Forest) ─────────────────────────


class MerchantFeatures(BaseModel):
    merchant_id: str
    volume: float = Field(description="Nombre de transactions sur la période.")
    avg_amount: float = Field(description="Montant moyen (FCFA).")
    distinct_customers: float = 0.0
    night_ratio: float = Field(
        default=0.0, description="Part des transactions nocturnes (0-1)."
    )


class MerchantDetectionResponse(BaseModel):
    merchant_id: str
    is_anomaly: bool
    severity: Severity
    score: float = Field(description="Score d'isolement (plus bas = plus atypique).")
    explanation: str
