"""
Service IA — FastAPI.

Détection d'anomalies :
- /detect/channel  : série temporelle agrégée → résidu hors bande (interprétable).
- /detect/merchant : features marchand → Isolation Forest (scikit-learn).

Modèles chargés/entraînés UNE SEULE FOIS au démarrage (CLAUDE.md §4).
Principe RG-10 : ce service détecte et propose, il n'écrit jamais en base
et ne déclenche aucune action corrective.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.models.merchant_detector import detector
from app.routers.detect import router as detect_router
from app.routers.assist import router as assist_router
from app.routers.demo_api import router as demo_api_router
from app.schemas.health import HealthResponse


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Chargement/entraînement du modèle au démarrage (pas à chaque requête).
    detector.load_or_train()
    yield


app = FastAPI(
    title="Service IA — Détection d'anomalies",
    description="Détection d'anomalies canal (séries) et marchand (Isolation Forest).",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(detect_router)
app.include_router(assist_router)
app.include_router(demo_api_router)


@app.get("/health", response_model=HealthResponse, tags=["health"])
def health() -> HealthResponse:
    """Liveness probe consommée par docker-compose et le backend."""
    return HealthResponse()
