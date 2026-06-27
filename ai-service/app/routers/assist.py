"""
Assistance IA pour la réconciliation (interprétable, sans modèle lourd) :
- suggestion de mapping de colonnes,
- matching flou sur les entrées non appariées.

Principe RG-10 : ces endpoints PROPOSENT et SCORENT. L'humain valide.
"""

from difflib import SequenceMatcher

from fastapi import APIRouter

from app.models.merchant_detector import detector
from app.schemas.assist import (
    FuzzyMatchRequest,
    FuzzyMatchResponse,
    FuzzyPair,
    MappingRequest,
    MappingResponse,
    MappingSuggestion,
    RetrainRequest,
    RetrainResponse,
)

router = APIRouter(prefix="/ai", tags=["assist"])

# Mots-clés par champ du canevas (heuristique de mapping).
_FIELD_HINTS = {
    "externalRef": ["ref", "reference", "id_trans", "transaction", "settlement", "id"],
    "amount": ["amount", "montant", "gross", "brut", "value", "net"],
    "currency": ["currency", "devise"],
    "valueDate": ["date", "value_date", "date_oper", "date_regl", "datetime"],
    "counterparty": ["partner", "operateur", "partenaire", "merchant", "marchand", "tier"],
    "category": ["channel", "canal", "category", "categorie", "type"],
    "label": ["label", "libelle", "statut", "status", "desc"],
}


def _similarity(a: str, b: str) -> float:
    return SequenceMatcher(None, a.lower(), b.lower()).ratio()


@router.post("/suggest-mapping", response_model=MappingResponse)
def suggest_mapping(req: MappingRequest) -> MappingResponse:
    """Propose pour chaque champ du canevas la colonne source la plus probable."""
    suggestions: list[MappingSuggestion] = []
    for field, hints in _FIELD_HINTS.items():
        best_col, best_score = None, 0.0
        for col in req.headers:
            c = col.lower()
            # Score = max(inclusion d'un mot-clé, similarité au champ)
            kw = max((1.0 if h in c else _similarity(h, c)) for h in hints)
            if kw > best_score:
                best_col, best_score = col, kw
        if best_col and best_score >= 0.5:
            suggestions.append(
                MappingSuggestion(field=field, column=best_col, confidence=round(best_score, 2))
            )
        else:
            suggestions.append(MappingSuggestion(field=field, column=None, confidence=0.0))
    return MappingResponse(suggestions=suggestions)


@router.post("/fuzzy-match", response_model=FuzzyMatchResponse)
def fuzzy_match(req: FuzzyMatchRequest) -> FuzzyMatchResponse:
    """
    Propose des appariements probables entre LEFT et RIGHT non matchés :
    similarité de référence + proximité de montant. Score combiné ∈ [0,1].
    """
    pairs: list[FuzzyPair] = []
    used_right: set[str] = set()

    for l in req.left:
        best = None
        best_score = 0.0
        best_reason = ""
        for r in req.right:
            if r.id in used_right:
                continue
            ref_sim = _similarity(l.ref, r.ref)
            denom = max(abs(l.amount), 1.0)
            amount_close = 1.0 - min(abs(l.amount - r.amount) / denom, 1.0)
            # Pondération : la référence prime, le montant confirme.
            score = 0.6 * ref_sim + 0.4 * amount_close
            if score > best_score:
                best, best_score = r, score
                best_reason = (
                    f"réf ~{int(ref_sim * 100)}%, montant ~{int(amount_close * 100)}%"
                )
        # Seuil de proposition : on ne suggère que les cas plausibles.
        if best and best_score >= 0.55:
            used_right.add(best.id)
            pairs.append(
                FuzzyPair(
                    left_id=l.id,
                    right_id=best.id,
                    score=round(best_score, 3),
                    reason=best_reason,
                )
            )
    return FuzzyMatchResponse(pairs=pairs)


@router.post("/retrain/merchant", response_model=RetrainResponse)
def retrain_merchant(req: RetrainRequest) -> RetrainResponse:
    """
    Réentraîne le détecteur marchand (Isolation Forest) en intégrant le feedback
    humain (RG-12). Les FAUX POSITIFS qualifiés sont fournis comme profils
    « normaux » supplémentaires → l'IA cesse de les signaler. Re-sérialise et
    recharge le modèle. RG-10 : agit sur le modèle, jamais sur les transactions.
    """
    size = detector.retrain(req.normal_samples, req.contamination)
    return RetrainResponse(
        retrained=True,
        training_size=size,
        added_samples=len(req.normal_samples),
    )
