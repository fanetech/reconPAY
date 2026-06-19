"""Endpoints de détection d'anomalies. Stateless, aucune écriture (RG-10)."""

from fastapi import APIRouter

from app.models.channel_detector import detect_channel
from app.models.merchant_detector import detector
from app.schemas.detection import (
    ChannelDetectionRequest,
    ChannelDetectionResponse,
    MerchantDetectionResponse,
    MerchantFeatures,
)

router = APIRouter(prefix="/detect", tags=["detection"])


@router.post("/channel", response_model=ChannelDetectionResponse)
def detect_channel_endpoint(
    req: ChannelDetectionRequest,
) -> ChannelDetectionResponse:
    """Détecte une anomalie sur la série temporelle agrégée d'un canal."""
    return detect_channel(req)


@router.post("/merchant", response_model=MerchantDetectionResponse)
def detect_merchant_endpoint(feats: MerchantFeatures) -> MerchantDetectionResponse:
    """Score le profil d'un marchand via Isolation Forest."""
    return detector.detect(feats)
