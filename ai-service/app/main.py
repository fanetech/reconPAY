"""
Service IA — FastAPI.

J0 : expose uniquement /health. Les endpoints de détection
(/detect/channel, /detect/merchant) et le chargement des modèles
(Prophet, Isolation Forest) seront ajoutés au jalon J4.

Principe RG-10 : ce service détecte et propose, il n'écrit jamais en base
et ne déclenche aucune action corrective.
"""

from fastapi import FastAPI

from app.schemas.health import HealthResponse

app = FastAPI(
    title="Service IA — Détection d'anomalies",
    description="Détection d'anomalies canal (Prophet) et marchand (Isolation Forest).",
    version="0.1.0",
)


@app.get("/health", response_model=HealthResponse, tags=["health"])
def health() -> HealthResponse:
    """Liveness probe consommée par docker-compose et le backend."""
    return HealthResponse()
