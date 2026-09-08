from __future__ import annotations

import re
from typing import Optional, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

SexLiteral = Literal["male", "female", "other", "unknown"]


class CreateUserBody(BaseModel):
    """
    Create a user row.
    """
    model_config = ConfigDict(extra="forbid")

    id: Optional[str] = Field(None, min_length=1, max_length=200)
    externalId: Optional[str] = Field(None, min_length=1, max_length=200)


class ProfileUpsertBody(BaseModel):
    """
    Upsert a user profile (idempotent on user_id from header).
    """
    model_config = ConfigDict(extra="forbid")

    displayName: Optional[str] = Field(None, max_length=200)
    email: Optional[str] = None
    phone: Optional[str] = Field(None, max_length=40)
    tz: Optional[str] = Field(None, max_length=64)
    locale: Optional[str] = Field(None, max_length=16)
    dob: Optional[str] = None
    sex: Optional[SexLiteral] = None
    heightCm: Optional[float] = Field(None, gt=0, le=300)
    weightKg: Optional[float] = Field(None, gt=0, le=600)
    avatarUrl: Optional[str] = Field(None, max_length=2048)

    @field_validator("dob")
    @classmethod
    def _validate_dob(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        if not _DATE_RE.match(v):
            raise ValueError("dob must be YYYY-MM-DD")
        return v


class UpdateCallTokenBody(BaseModel):
    """
    Update user's call token and optionally device type.
    """
    model_config = ConfigDict(extra="forbid")

    call_token: str = Field(..., min_length=1, max_length=500)
    device_type: Optional[str] = Field(None, max_length=100, description="Device type (e.g., iOS, Android, Web)")


class UpdatePatientTargetsBody(BaseModel):
    """
    Update clinical phenotypes and targets (Super Admin Only).
    """
    model_config = ConfigDict(extra="forbid")
    
    clinical_phenotype: Optional[str] = Field(None, max_length=50)
    target_thresholds: Optional[dict] = Field(None, description="Granular numeric targets for the UI AI")
    audit_reason: Optional[str] = Field(None, max_length=500)


class TrackedUserItem(BaseModel):
    """
    A single tracked user with relationship info.
    """
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., description="User ID of the tracked user")
    display_name: Optional[str] = Field(None, description="Display name of the tracked user")
    relationship_type: str = Field(..., description="Relationship type (e.g., friend, family, patient)")


class TrackedUsersResponse(BaseModel):
    """
    Response for GET /v1/users/fetchtrackedusers
    """
    model_config = ConfigDict(extra="forbid")

    ok: bool = Field(default=True, description="Success status")
    users: list[TrackedUserItem] = Field(..., description="List of tracked users")
    total_count: int = Field(..., description="Total number of tracked users")
