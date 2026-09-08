from __future__ import annotations

from typing import Optional
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends

from ..cognito_auth import Actor
from ..constants import api_path
from ..exceptions import AuthorizationError, ConflictError, ValidationError
from ..repositories import DeviceRepository, UserRepository
from ..schemas.devices import DeviceUpsertBody, FitnessBandBatteryBody
from .deps import get_actor, require_patient_access, get_device_repo, get_user_repo

router = APIRouter(prefix=api_path("devices"), tags=["devices"])


@router.post("")
async def upsert_device(
    body: DeviceUpsertBody,
    actor: Actor = Depends(get_actor),
    device_repo: DeviceRepository = Depends(get_device_repo),
    user_repo: UserRepository = Depends(get_user_repo),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    if body.user_id and str(body.user_id) != actor.id:
        raise AuthorizationError("Cannot pair a device to another user")
    user_id = actor.id

    await user_repo.ensure_user(user_id)

    if isinstance(body.sst, int):
        paired_at = datetime.fromtimestamp(body.sst, tz=timezone.utc)
    else:
        paired_at = datetime.fromisoformat(body.sst.replace('Z', '+00:00'))
        if paired_at.tzinfo is None:
            paired_at = paired_at.replace(tzinfo=timezone.utc)
        else:
            paired_at = paired_at.astimezone(timezone.utc)

    expires_at = None
    if body.device_type.upper() == "CGM":
        expires_at = paired_at + timedelta(days=10)

    ownership = await device_repo.check_device_ownership(
        serial=body.tag_id, user_id=user_id, device_type=body.device_type
    )

    if not ownership["is_new"] and not ownership["is_same_user"]:
        raise ConflictError("This device is currently paired to another user")

    if body.device_type.upper() == "CGM":
        await device_repo.upsert_cgm_sensor(
            user_id=user_id,
            data={
                "sensorSerial": body.tag_id, "deviceId": None, "vendor": None,
                "pairedAt": paired_at.isoformat(), "pairedTz": None,
                "expiresAt": expires_at.isoformat() if expires_at else None,
                "status": "active", "deviceType": body.device_type,
                "sessionStartedAt": paired_at.isoformat(),
            },
        )
    else:
        await device_repo.upsert_fitness_band(
            user_id=user_id,
            data={
                "bandSerial": body.tag_id, "name": None, "deviceId": None, "vendor": None,
                "pairedAt": paired_at.isoformat(), "pairedTz": None,
                "status": "active", "deviceType": body.device_type,
                "sessionStartedAt": paired_at.isoformat(),
                "expiresAt": expires_at.isoformat() if expires_at else None,
            },
        )

    if ownership["is_new"]:
        return {"ok": True, "status": "paired"}
    else:
        return {"ok": True, "status": "updated"}


@router.post("/fitness_bands/{bandSerial}/battery")
async def post_band_battery(
    bandSerial: str,
    body: FitnessBandBatteryBody,
    actor: Actor = Depends(get_actor),
    device_repo: DeviceRepository = Depends(get_device_repo),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    await device_repo.insert_fitness_band_battery(
        user_id=actor.id, band_serial=bandSerial,
        level_percent=body.levelPercent, ts=body.ts,
    )
    return {"ok": True}


@router.get("/history")
async def get_devices_history(
    user_id: int,
    include_inactive: bool = True,
    actor: Actor = Depends(require_patient_access),
    device_repo: DeviceRepository = Depends(get_device_repo),
):
    devices = await device_repo.get_devices_history(user_id=str(user_id), include_inactive=include_inactive)
    return {"devices": devices}
