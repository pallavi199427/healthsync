from __future__ import annotations

import json

from fastapi import APIRouter, Depends

from ..appointments.core.google_client import get_google_service
from ..constants import api_path
from ..exceptions import ValidationError
from ..repositories import AuditLogRepository, GoogleCredentialsRepository
from ..schemas.google_credentials import GoogleCredentialStatus, GoogleCredentialUpdateBody
from ..settings import settings
from .deps import format_staff_actor, get_audit_log_repo, get_google_credentials_repo, require_technical_admin

router = APIRouter(prefix=api_path("admin/google-credential"), tags=["google-credential-admin"])

_REQUIRED_FIELDS = ("client_email", "private_key")


def _validate_service_account_json(raw: str) -> None:
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as e:
        raise ValidationError("credential_json must be valid JSON") from e

    if not isinstance(parsed, dict):
        raise ValidationError("credential_json must be a JSON object")
    if parsed.get("type") != "service_account":
        raise ValidationError("credential_json must be a Google service-account key (type must be 'service_account')")
    missing = [f for f in _REQUIRED_FIELDS if not parsed.get(f)]
    if missing:
        raise ValidationError(f"credential_json is missing required field(s): {', '.join(missing)}")


@router.get("", response_model=GoogleCredentialStatus)
async def get_google_credential_status(
    token_data: dict = Depends(require_technical_admin),
    repo: GoogleCredentialsRepository = Depends(get_google_credentials_repo),
):
    metadata = await repo.get_metadata()
    if metadata is None:
        return GoogleCredentialStatus(configured=False)
    return GoogleCredentialStatus(
        configured=True,
        updated_at=metadata["updated_at"],
        updated_by=metadata["updated_by"],
    )


@router.put("", response_model=GoogleCredentialStatus)
async def update_google_credential(
    body: GoogleCredentialUpdateBody,
    token_data: dict = Depends(require_technical_admin),
    repo: GoogleCredentialsRepository = Depends(get_google_credentials_repo),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    _validate_service_account_json(body.credential_json)

    actor = format_staff_actor(token_data)
    await repo.set(body.credential_json, updated_by=actor)

    # Overlay onto the live settings singleton — same mechanic as
    # apply_db_overrides() in settings.py, but for this one credential
    # rather than an EDITABLE_SETTINGS_KEYS entry (this value must never be
    # echoed back through the generic settings screen).
    settings.GOOGLE_SERVICE_ACCOUNT_JSON = body.credential_json

    # get_google_service() is @lru_cache'd — clear it so this worker's live
    # Calendar client picks up the new credential immediately instead of
    # keeping the one built from whatever was configured at process start.
    get_google_service.cache_clear()

    await audit_repo.record(
        actor=actor, action="google_credential.rotated",
        resource_type="google_credentials", resource_id="google_calendar",
        metadata={"updated_by": actor},
    )

    metadata = await repo.get_metadata()
    return GoogleCredentialStatus(
        configured=True,
        updated_at=metadata["updated_at"],
        updated_by=metadata["updated_by"],
    )
