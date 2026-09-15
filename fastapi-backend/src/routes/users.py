from __future__ import annotations

import logging

from fastapi import APIRouter, Depends

from ..cognito_auth import Actor
from ..constants import api_path
from ..exceptions import AuthorizationError, ValidationError
from ..repositories import UserRepository
from ..schemas.users import CreateUserBody, ProfileUpsertBody, UpdateCallTokenBody, TrackedUsersResponse, TrackedUserItem, UpdatePatientTargetsBody
from ..external.revival_api import get_revival_client
from ..external.profile_mapper import map_profile_to_db
from .deps import format_staff_actor, get_actor, get_user_repo
from ..auth import require_staff

router = APIRouter(prefix=api_path("users"), tags=["users"])
logger = logging.getLogger(__name__)


@router.post("")
async def create_user(
    body: CreateUserBody,
    repo: UserRepository = Depends(get_user_repo),
):
    if not body.id:
        raise ValidationError("id is required to create a user")
    user_id = body.id
    await repo.create_user(user_id=user_id, external_id=(body.external_id or None))

    profile_fetched = False
    profile_error = None

    try:
        numeric_user_id = int(user_id)
        logger.info(f"Fetching profile for user {numeric_user_id} from external API")
        revival_client = get_revival_client()
        api_profile = await revival_client.get_user_profile(numeric_user_id)
        db_profile = map_profile_to_db(api_profile)
        await repo.upsert_profile(user_id=user_id, profile=db_profile)
        profile_fetched = True
        logger.info(f"Successfully fetched and saved profile for user {numeric_user_id}")
    except ValueError:
        logger.info(f"User ID {user_id} is not numeric, skipping external API profile fetch")
    except Exception as e:
        profile_error = str(e)
        logger.warning(f"Failed to fetch profile for user {user_id} from external API: {e}")

    return {
        "ok": True, "id": user_id,
        "profile_fetched": profile_fetched,
        "profile_error": profile_error if profile_error else None,
    }


@router.post("/profile")
async def upsert_profile(
    body: ProfileUpsertBody,
    actor: Actor = Depends(get_actor),
    repo: UserRepository = Depends(get_user_repo),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    await repo.upsert_profile(
        user_id=actor.id,
        profile={
            "display_name": body.displayName, "email": body.email, "phone": body.phone,
            "tz": body.tz, "locale": body.locale, "dob": body.dob, "sex": body.sex,
            "height_cm": body.heightCm, "weight_kg": body.weightKg, "avatar_url": body.avatarUrl,
        },
    )
    return {"ok": True}


@router.get("/{user_id}/profile")
async def get_profile(
    user_id: str,
    actor: Actor = Depends(get_actor),
    repo: UserRepository = Depends(get_user_repo),
):
    if actor.kind != "patient" or user_id != actor.id:
        raise AuthorizationError("Cannot access another user's profile")
    profile = await repo.get_user_profile(user_id)
    return profile or {}


@router.patch("/call-token", status_code=200)
async def update_call_token(
    body: UpdateCallTokenBody,
    actor: Actor = Depends(get_actor),
    repo: UserRepository = Depends(get_user_repo),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    await repo.update_call_token(user_id=actor.id, call_token=body.call_token, device_type=body.device_type)
    return {"ok": True, "message": "Call token updated successfully"}


@router.get("/fetchtrackedusers", response_model=TrackedUsersResponse)
async def fetch_tracked_users(
    user_id: str,
    actor: Actor = Depends(get_actor),
    repo: UserRepository = Depends(get_user_repo),
):
    if actor.kind != "patient" or user_id != actor.id:
        raise AuthorizationError("Cannot access another user's tracked users")
    tracked_users = await repo.get_tracked_users(user_id)
    return TrackedUsersResponse(
        ok=True,
        users=[TrackedUserItem(**user) for user in tracked_users],
        total_count=len(tracked_users),
    )

@router.patch("/{user_id}/targets")
async def update_patient_targets(
    user_id: str,
    body: UpdatePatientTargetsBody,
    token_data: dict = Depends(require_staff),
    repo: UserRepository = Depends(get_user_repo),
):
    # Enforce RBAC
    if token_data.get("role") not in ("program_admin", "dha_admin"):
        raise AuthorizationError("Insufficient privileges to modify clinical targets")

    actor = format_staff_actor(token_data)
    await repo.update_patient_targets(
        user_id=user_id,
        phenotype=body.clinical_phenotype,
        thresholds=body.target_thresholds,
        updated_by=actor,
        audit_reason=body.audit_reason,
    )
    return {"ok": True}


@router.get("/{user_id}/targets")
async def get_patient_targets(
    user_id: str,
    token_data: dict = Depends(require_staff),
    repo: UserRepository = Depends(get_user_repo),
):
    profile = await repo.get_user_profile(user_id)
    if not profile:
        return {"clinical_phenotype": None, "target_thresholds": None}
    return {
        "clinical_phenotype": profile.get("clinical_phenotype"),
        "target_thresholds": profile.get("target_thresholds"),
    }
