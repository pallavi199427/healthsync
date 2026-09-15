"""
Lifestyle Information API Routes
Endpoints for managing patient lifestyle information including sleep schedule, diet preferences, and activity level
"""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..constants import api_path
from ..exceptions import HealthSyncError, NotFoundError, ValidationError
from ..repositories import LifestyleInfoRepository
from ..schemas.lifestyle import LifestyleInfoCreate, LifestyleInfoResponse
from .deps import get_lifestyle_repo, require_staff_actor


router = APIRouter(prefix=api_path("lifestyle-info"), tags=["lifestyle-info"])


@router.post("/{user_id}", response_model=LifestyleInfoResponse, status_code=201)
async def create_or_update_lifestyle_info(
    user_id: int,
    data: LifestyleInfoCreate,
    repo: LifestyleInfoRepository = Depends(get_lifestyle_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Create or update lifestyle information for a user.

    If lifestyle info already exists for this user, it will be updated.
    Otherwise, a new record will be created.

    Args:
        user_id: The user ID
        data: Lifestyle information data

    Returns:
        The created/updated lifestyle information
    """
    try:
        info = await repo.upsert_lifestyle_info(
            user_id=user_id,
            wake_time=data.wake_time,
            sleep_time=data.sleep_time,
            work_start_time=data.work_start_time,
            work_end_time=data.work_end_time,
            diet_preferences=data.diet_preferences,
            allergies_intolerances=data.allergies_intolerances,
            activity_level=data.activity_level,
            recorded_by=data.recorded_by
        )

        if not info:
            raise HealthSyncError("Failed to save lifestyle information")

        return info

    except ValueError as e:
        raise ValidationError(str(e)) from e
    except HealthSyncError:
        raise
    except Exception:
        raise


@router.get("/{user_id}", response_model=LifestyleInfoResponse)
async def get_lifestyle_info(
    user_id: int,
    repo: LifestyleInfoRepository = Depends(get_lifestyle_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Get lifestyle information for a user.

    Args:
        user_id: The user ID

    Returns:
        Lifestyle information or 404 if not found
    """
    info = await repo.get_lifestyle_info(user_id=user_id)
    if not info:
        raise NotFoundError("No lifestyle information found for this user")
    return info


@router.delete("/{user_id}", status_code=204)
async def delete_lifestyle_info(
    user_id: int,
    repo: LifestyleInfoRepository = Depends(get_lifestyle_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Delete lifestyle information for a user.

    Args:
        user_id: The user ID

    Returns:
        204 No Content on success
    """
    deleted = await repo.delete_lifestyle_info(user_id=user_id)
    if not deleted:
        raise NotFoundError("Lifestyle information not found")
