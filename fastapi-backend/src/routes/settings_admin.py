from __future__ import annotations

from fastapi import APIRouter, Depends

from ..constants import api_path
from ..exceptions import ValidationError
from ..repositories import AppSettingsRepository, AuditLogRepository
from ..schemas.settings import SettingItem, SettingsListResponse, SettingsUpdateBody
from ..settings import (
    EDITABLE_SETTINGS_KEYS,
    EDITABLE_SETTINGS_METADATA,
    Settings,
    apply_db_overrides,
    missing_email_verification_requirements,
    settings,
)
from .deps import format_staff_actor, get_app_settings_repo, get_audit_log_repo, require_technical_admin

router = APIRouter(prefix=api_path("admin/settings"), tags=["settings-admin"])


def _setting_type(key: str) -> str:
    annotation = Settings.model_fields[key].annotation
    if annotation is bool:
        return "boolean"
    if annotation is int:
        return "integer"
    return "string"


@router.get("", response_model=SettingsListResponse)
async def list_settings(
    token_data: dict = Depends(require_technical_admin),
):
    items = [
        SettingItem(
            key=key,
            value=getattr(settings, key),
            type=_setting_type(key),
            label=EDITABLE_SETTINGS_METADATA[key]["label"],
            description=EDITABLE_SETTINGS_METADATA[key]["description"],
        )
        for key in sorted(EDITABLE_SETTINGS_KEYS)
    ]
    return SettingsListResponse(settings=items)


@router.patch("", response_model=SettingItem)
async def update_setting(
    body: SettingsUpdateBody,
    token_data: dict = Depends(require_technical_admin),
    repo: AppSettingsRepository = Depends(get_app_settings_repo),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    if body.key not in EDITABLE_SETTINGS_KEYS:
        # Hard backstop — not just a UI-level restriction. Any key outside
        # this allowlist (e.g. DATABASE_URL, JWT_SECRET) is rejected here
        # regardless of caller, token, or role.
        raise ValidationError(f"'{body.key}' is not an editable setting")

    old_value = getattr(settings, body.key)

    if body.key == "EMAIL_VERIFICATION_ENABLED" and body.value:
        missing = missing_email_verification_requirements()
        if missing:
            raise ValidationError(
                f"Cannot enable email verification — missing required config: {', '.join(missing)}"
            )

    value_str = str(body.value)
    actor = format_staff_actor(token_data)

    await repo.set(body.key, value_str, updated_by=actor)
    apply_db_overrides({body.key: value_str})

    await audit_repo.record(
        actor=actor, action="settings.updated", resource_type="app_settings",
        resource_id=body.key,
        metadata={"old_value": old_value, "new_value": getattr(settings, body.key)},
    )

    return SettingItem(
        key=body.key,
        value=getattr(settings, body.key),
        type=_setting_type(body.key),
        label=EDITABLE_SETTINGS_METADATA[body.key]["label"],
        description=EDITABLE_SETTINGS_METADATA[body.key]["description"],
    )
