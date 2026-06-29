"""
Mini-API métier de démonstration : expose des transactions et des règlements
en JSON, pour tester le connecteur « source API » de la plateforme.

⚠️ Données fictives, uniquement pour la démonstration. Ce n'est pas le rôle du
service IA en production ; c'est un stub pratique car déjà conteneurisé et
joignable en interne (http://ai-service:8000).
"""

from fastapi import APIRouter

router = APIRouter(prefix="/demo-api", tags=["demo-api"])

# Transactions internes (côté gauche).
_TRANSACTIONS = [
    {"reference": "API-001", "montant": 64000, "canal": "TPE", "marchand": "MID-200", "date": "2026-07-15 09:00:00"},
    {"reference": "API-002", "montant": 18500, "canal": "MOBILE_MONEY", "marchand": "MID-201", "date": "2026-07-15 10:20:00"},
    {"reference": "API-003", "montant": 92000, "canal": "ECOMMERCE", "marchand": "MID-202", "date": "2026-07-15 11:40:00"},
    {"reference": "API-004", "montant": 31000, "canal": "TPE", "marchand": "MID-200", "date": "2026-07-15 13:05:00"},
    {"reference": "API-005", "montant": 120000, "canal": "ECOMMERCE", "marchand": "MID-203", "date": "2026-07-15 15:30:00"},
    {"reference": "API-006", "montant": 7800, "canal": "MOBILE_MONEY", "marchand": "MID-201", "date": "2026-07-15 17:10:00"},
]

# Règlements partenaires (côté droit). Référence préfixée STL-.
_SETTLEMENTS = [
    {"ref": "STL-API-001", "brut": 64000, "frais": 960, "net": 63040, "partenaire": "ECOBANK", "canal": "TPE", "date": "2026-07-16 08:00:00"},
    {"ref": "STL-API-002", "brut": 18500, "frais": 185, "net": 18315, "partenaire": "ORANGE", "canal": "MOBILE_MONEY", "date": "2026-07-16 08:00:00"},
    {"ref": "STL-API-003", "brut": 92000, "frais": 1380, "net": 90620, "partenaire": "BOA", "canal": "ECOMMERCE", "date": "2026-07-16 08:00:00"},
    {"ref": "STL-API-004", "brut": 31000, "frais": 465, "net": 30535, "partenaire": "ECOBANK", "canal": "TPE", "date": "2026-07-23 08:00:00"},
    {"ref": "STL-API-006", "brut": 7800, "frais": 78, "net": 7722, "partenaire": "ORANGE", "canal": "MOBILE_MONEY", "date": "2026-07-16 08:00:00"},
    {"ref": "STL-API-077", "brut": 25000, "frais": 375, "net": 24625, "partenaire": "BOA", "canal": "TPE", "date": "2026-07-16 08:00:00"},
]


@router.get("/transactions")
def transactions() -> dict:
    """Renvoie les transactions sous { "data": [...] } (chemin JSON = data)."""
    return {"data": _TRANSACTIONS}


@router.get("/settlements")
def settlements() -> dict:
    return {"data": _SETTLEMENTS}
