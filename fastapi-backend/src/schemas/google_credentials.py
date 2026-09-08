from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class GoogleCredentialStatus(BaseModel):
    configured: bool
    updated_at: Optional[datetime] = None
    updated_by: Optional[str] = None


class GoogleCredentialUpdateBody(BaseModel):
    credential_json: str
