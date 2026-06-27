"""Schémas pour les fonctions d'assistance IA (mapping, matching flou)."""

from pydantic import BaseModel, Field


class MappingRequest(BaseModel):
    headers: list[str]
    sample_rows: list[dict] = Field(default_factory=list)


class MappingSuggestion(BaseModel):
    field: str
    column: str | None
    confidence: float


class MappingResponse(BaseModel):
    suggestions: list[MappingSuggestion]


class FuzzyEntry(BaseModel):
    id: str
    ref: str
    amount: float
    value_date: str | None = None


class FuzzyMatchRequest(BaseModel):
    left: list[FuzzyEntry]
    right: list[FuzzyEntry]
    amount_tolerance_pct: float = 2.0


class FuzzyPair(BaseModel):
    left_id: str
    right_id: str
    score: float
    reason: str


class FuzzyMatchResponse(BaseModel):
    pairs: list[FuzzyPair]


class RetrainRequest(BaseModel):
    # Profils (features) issus du feedback à intégrer comme « normaux »
    # (ex. faux positifs : volume, avg_amount, distinct_customers, night_ratio).
    normal_samples: list[list[float]] = Field(default_factory=list)
    contamination: float = 0.05


class RetrainResponse(BaseModel):
    retrained: bool
    training_size: int
    added_samples: int
