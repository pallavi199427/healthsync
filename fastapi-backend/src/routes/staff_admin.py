from __future__ import annotations

import logging
import secrets
import string

from fastapi import APIRouter, Depends, Path

from ..constants import api_path
from ..exceptions import NotFoundError
from ..repositories import StaffRepository
from ..schemas.staff import (
    StaffListResponse,
    StaffStatusUpdateBody,
    StaffRoleUpdateBody,
    ResetPasswordResponse,
)
from ..auth import hash_password
from .deps import get_staff_repo, require_program_admin

router = APIRouter(prefix=api_path("staff"), tags=["staff-admin"])
logger = logging.getLogger(__name__)


def _generate_temp_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(12))


@router.get("", response_model=StaffListResponse)
async def list_staff(
    token_data: dict = Depends(require_program_admin),
    repo: StaffRepository = Depends(get_staff_repo),
):
    staff = await repo.list_staff()
    return StaffListResponse(staff=staff)


@router.get("/pending", response_model=StaffListResponse)
async def list_pending_staff(
    token_data: dict = Depends(require_program_admin),
    repo: StaffRepository = Depends(get_staff_repo),
):
    """Staff accounts awaiting program_admin approval (created inactive via self-signup)."""
    staff = await repo.list_pending_staff()
    return StaffListResponse(staff=staff)


@router.patch("/{staff_id}/status")
async def update_staff_status(
    body: StaffStatusUpdateBody,
    staff_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    repo: StaffRepository = Depends(get_staff_repo),
):
    updated = await repo.set_active(staff_id, body.is_active)
    if not updated:
        raise NotFoundError(f"Staff '{staff_id}' not found")
    logger.info("Staff %s active status set to %s by staff=%s", staff_id, body.is_active, token_data.get("sub"))
    return {"ok": True, "staff": updated}


@router.patch("/{staff_id}/role")
async def update_staff_role(
    body: StaffRoleUpdateBody,
    staff_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    repo: StaffRepository = Depends(get_staff_repo),
):
    updated = await repo.update_role(staff_id, body.role)
    if not updated:
        raise NotFoundError(f"Staff '{staff_id}' not found")
    logger.info("Staff %s role set to %s by staff=%s", staff_id, body.role, token_data.get("sub"))
    return {"ok": True, "staff": updated}


@router.post("/{staff_id}/reset-password", response_model=ResetPasswordResponse)
async def reset_staff_password(
    staff_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    repo: StaffRepository = Depends(get_staff_repo),
):
    existing = await repo.get_staff_by_id(staff_id)
    if not existing:
        raise NotFoundError(f"Staff '{staff_id}' not found")

    temp_password = _generate_temp_password()
    await repo.update_password_hash(staff_id, hash_password(temp_password))
    logger.info("Password reset for staff=%s by staff=%s", staff_id, token_data.get("sub"))
    return ResetPasswordResponse(staff_id=staff_id, temporary_password=temp_password)
