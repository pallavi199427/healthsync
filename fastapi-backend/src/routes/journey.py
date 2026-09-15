"""
Journey endpoints - user progress through onboarding and program milestones.
"""
import logging
from typing import Optional, Dict, Any
from fastapi import APIRouter, Path, Query, Depends
from psycopg import AsyncConnection

from ..cognito_auth import Actor, format_actor
from ..constants import api_path
from ..db import get_db
from ..exceptions import NotFoundError, InternalServerError, ValidationError
from ..repositories import JourneyRepository
from ..schemas.journey import JourneyPayload, JourneyMilestone, JourneyMilestoneUpdate
from .deps import require_staff_actor, require_patient_access

logger = logging.getLogger(__name__)

router = APIRouter(prefix=api_path())

_BATCH_MAX_USER_IDS = 200


@router.get("/users/batch/journey")
async def get_batch_journey(
    user_ids: str = Query(..., description="Comma-separated list of user IDs (e.g., '224,238,166')"),
    conn: AsyncConnection = Depends(get_db),
    actor: str = Depends(require_staff_actor),
) -> Dict[str, Any]:
    """
    Batch fetch journey/milestone data for multiple users in a single request — avoids
    the N+1 pattern of calling GET /users/{user_id}/journey once per patient when loading
    a patient list (see frontend/src/services/realApi.ts's patient-list load, which this
    endpoint is meant to replace).

    Returns a dictionary mapping user_id to their journey payload, same shape as the
    single-user endpoint:
    {
      "224": {"current_milestone_id": "...", "milestones": [...], "programName": "..."},
      "238": {"current_milestone_id": "...", "milestones": [...], "programName": "..."}
    }
    """
    id_strings = [uid.strip() for uid in user_ids.split(",") if uid.strip()]
    if not id_strings:
        raise ValidationError("No valid user IDs provided")
    if len(id_strings) > _BATCH_MAX_USER_IDS:
        raise ValidationError(f"Too many user IDs — maximum {_BATCH_MAX_USER_IDS} per request")

    try:
        parsed_ids = [int(uid) for uid in id_strings]
    except ValueError as e:
        raise ValidationError("user_ids must be a comma-separated list of integers") from e

    try:
        journeys_by_user = await JourneyRepository.get_journey_for_users(conn, parsed_ids)
    except Exception as e:
        logger.exception("Failed to batch-fetch journeys for users=%s", parsed_ids)
        raise InternalServerError("Failed to fetch batch journey data") from e

    result: Dict[str, Any] = {}
    for uid in parsed_ids:
        milestones_data = journeys_by_user.get(uid, [])
        milestones = [JourneyMilestone(**m) for m in milestones_data]
        current = next((m for m in milestones if m.status != "COMPLETED"), None)
        current_milestone_id = current.milestone_key if current else (milestones[0].milestone_key if milestones else "unknown")
        result[str(uid)] = JourneyPayload(
            current_milestone_id=current_milestone_id,
            milestones=milestones,
            programName="Revival 360 Reversal Program",
        ).model_dump()

    return result


@router.get("/users/{user_id}/journey", response_model=JourneyPayload)
async def get_user_journey(
    user_id: int = Path(..., description="User ID"),
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
) -> JourneyPayload:
    """
    Get user's complete journey with all milestones.
    Returns milestones ordered by progression.
    """
    try:
        milestones_data = await JourneyRepository.get_user_journey(conn, user_id)
        milestones = [JourneyMilestone(**m) for m in milestones_data]
        current = await JourneyRepository.get_current_milestone(conn, user_id)
        current_milestone_id = current.get("milestone_key") if current else milestones[0].milestone_key if milestones else "unknown"
        return JourneyPayload(
            current_milestone_id=current_milestone_id,
            milestones=milestones,
            programName="Revival 360 Reversal Program",
        )
    except Exception as e:
        logger.exception("Failed to fetch journey for user=%s", user_id)
        raise InternalServerError("Failed to fetch user journey") from e


@router.get("/users/{user_id}/journey/current")
async def get_current_milestone(
    user_id: int = Path(..., description="User ID"),
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
) -> Optional[JourneyMilestone]:
    """Get the user's current (active) milestone."""
    try:
        current = await JourneyRepository.get_current_milestone(conn, user_id)
        return JourneyMilestone(**current) if current else None
    except Exception as e:
        logger.exception("Failed to fetch current milestone for user=%s", user_id)
        raise InternalServerError("Failed to fetch current milestone") from e


@router.get("/users/{user_id}/journey/progress")
async def get_journey_progress(
    user_id: int = Path(..., description="User ID"),
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
) -> Dict[str, Any]:
    """Get user's journey progress: completed, total, percentage."""
    try:
        return await JourneyRepository.get_milestone_progress(conn, user_id)
    except Exception as e:
        logger.exception("Failed to fetch journey progress for user=%s", user_id)
        raise InternalServerError("Failed to fetch journey progress") from e


@router.patch("/users/{user_id}/journey/{milestone_key}")
async def update_milestone(
    user_id: int = Path(..., description="User ID"),
    milestone_key: str = Path(..., description="Milestone key (e.g., 'medical_diagnostic')"),
    update: JourneyMilestoneUpdate = None,
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
) -> Optional[JourneyMilestone]:
    """
    Update a milestone's status and/or metadata.
    Typically called by:
    - Backend when lab completes a test → status='COMPLETED'
    - User when they take an action → status='IN_PROGRESS'
    - Admin unlock → status='ACTION_REQUIRED'
    """
    if not update:
        return None

    try:
        updated = await JourneyRepository.update_milestone_status(
            conn,
            user_id,
            milestone_key,
            status=update.status or "IN_PROGRESS",
            meta=update.meta,
            updated_by=format_actor(actor),
            audit_reason=update.audit_reason,
        )
        if updated is None:
            raise NotFoundError("milestone_not_found")
        return JourneyMilestone(**updated)
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to update milestone user=%s key=%s", user_id, milestone_key)
        raise InternalServerError("Failed to update milestone") from e


@router.post("/users/{user_id}/journey/{milestone_key}/unlock")
async def unlock_milestone(
    user_id: int = Path(..., description="User ID"),
    milestone_key: str = Path(..., description="Milestone key to unlock"),
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
) -> Optional[JourneyMilestone]:
    """Unlock a locked milestone (change from LOCKED → ACTION_REQUIRED)."""
    try:
        updated = await JourneyRepository.unlock_milestone(conn, user_id, milestone_key, updated_by=format_actor(actor))
        if updated is None:
            raise NotFoundError("milestone_not_found")
        return JourneyMilestone(**updated)
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to unlock milestone user=%s key=%s", user_id, milestone_key)
        raise InternalServerError("Failed to unlock milestone") from e


@router.post("/users/{user_id}/journey/{milestone_key}/complete")
async def complete_milestone(
    user_id: int = Path(..., description="User ID"),
    milestone_key: str = Path(..., description="Milestone key to complete"),
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
) -> Optional[JourneyMilestone]:
    """Complete a milestone (change to COMPLETED)."""
    try:
        updated = await JourneyRepository.complete_milestone(conn, user_id, milestone_key, updated_by=format_actor(actor))
        if updated is None:
            raise NotFoundError("milestone_not_found")
        return JourneyMilestone(**updated)
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to complete milestone user=%s key=%s", user_id, milestone_key)
        raise InternalServerError("Failed to complete milestone") from e
