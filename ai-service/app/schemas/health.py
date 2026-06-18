from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

ServiceStatus = Literal["ok", "degraded", "down"]


class HealthResponse(BaseModel):
    """Standard health payload, aligned with the other services."""

    service: str = "ai-service"
    status: ServiceStatus = "ok"
    timestamp: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
