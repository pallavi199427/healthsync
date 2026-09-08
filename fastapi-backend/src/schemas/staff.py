from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

StaffRole = Literal["doctor", "health_coach", "dha_admin", "program_admin", "technical_admin"]

# Self-signup is intentionally narrower than StaffRole — program_admin and
# technical_admin (and health_coach) can't be self-selected; a program_admin
# must promote via PATCH /staff/{id}/role if one of those is ever needed.
SelfSignupRole = Literal["doctor", "dha_admin"]


class StaffSignupBody(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8)
    full_name: str = Field(..., min_length=1)
    role: SelfSignupRole


class StaffLoginBody(BaseModel):
    email: EmailStr
    password: str


class StaffStatusUpdateBody(BaseModel):
    is_active: bool


class StaffRoleUpdateBody(BaseModel):
    role: StaffRole


class ResendVerificationBody(BaseModel):
    email: EmailStr


class VerifyEmailResponse(BaseModel):
    ok: bool
    message: str


class StaffItem(BaseModel):
    id: int
    email: str
    full_name: str | None
    role: str
    is_active: bool
    email_verified: bool
    created_at: datetime


class StaffListResponse(BaseModel):
    staff: list[StaffItem]


class ResetPasswordResponse(BaseModel):
    staff_id: int
    temporary_password: str
    message: str = "Password reset. Share this temporary password with the staff member directly — no email/SMS delivery is configured."
