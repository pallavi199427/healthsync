from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel


class AuditLogEntry(BaseModel):
    id: int
    occurred_at: datetime
    actor: str
    action: str
    resource_type: Optional[str] = None
    resource_id: Optional[str] = None
    metadata: Optional[dict[str, Any]] = None
    ip_address: Optional[str] = None


class AuditLogListResponse(BaseModel):
    entries: list[AuditLogEntry]
    total: int
