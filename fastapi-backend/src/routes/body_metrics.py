"""
Body Metrics API Routes
Endpoints for tracking body measurements including weight, height, BMI, and body fat percentage
"""
from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends

from ..constants import api_path
from ..exceptions import HealthSyncError, NotFoundError, ValidationError
from ..schemas.body_metrics import BodyMetricCreate, BodyMetricUpdate, BodyMetricResponse
from ..services.body_metrics_service import BodyMetricsService
from .deps import get_body_metrics_service, require_staff_actor


router = APIRouter(prefix=api_path("body-metrics"), tags=["body-metrics"])


@router.post("/{user_id}", response_model=BodyMetricResponse, status_code=201)
async def create_body_metric(
    user_id: int,
    data: BodyMetricCreate,
    actor: str = Depends(require_staff_actor),
    service: BodyMetricsService = Depends(get_body_metrics_service)
):
    """
    Create a new body metric entry.

    Auto-calculates:
    - BMI if weight and height are provided
    - Body fat % using US Navy method if sufficient measurements are provided:
      - Male: height, neck, waist
      - Female: height, neck, waist, hip
    - VFA (Visceral Fat Area) using Goel (primary) or Liu (secondary) formula if sufficient measurements:
      - Primary (Goel): age, gender, weight, height, waist, hip
      - Secondary (Liu): age, gender, weight, height, waist, neck (when hip is missing)

    Args:
        user_id: The user ID
        data: Body metric data

    Returns:
        The created body metric with auto-calculated BMI, body fat %, and VFA
    """
    try:
        metric = await service.create_metric(user_id=user_id, data=data)

        if not metric:
            raise HealthSyncError("Failed to create body metric")

        return metric

    except ValueError as e:
        raise ValidationError(str(e)) from e
    except HealthSyncError:
        raise
    except Exception:
        raise


@router.get("/{user_id}", response_model=List[BodyMetricResponse])
async def get_body_metrics(
    user_id: int,
    limit: int = 50,
    actor: str = Depends(require_staff_actor),
    service: BodyMetricsService = Depends(get_body_metrics_service)
):
    """
    Get body metrics history for a user.

    Args:
        user_id: The user ID
        limit: Maximum number of records to return (default 50, max 100)

    Returns:
        List of body metrics ordered by measured_date DESC
    """
    try:
        return await service.get_metrics(user_id=user_id, limit=limit)

    except Exception:
        raise


@router.get("/{user_id}/latest", response_model=BodyMetricResponse)
async def get_latest_body_metric(
    user_id: int,
    actor: str = Depends(require_staff_actor),
    service: BodyMetricsService = Depends(get_body_metrics_service)
):
    """
    Get the most recent body metric for a user.

    Args:
        user_id: The user ID

    Returns:
        Latest body metric or 404 if no metrics found
    """
    metric = await service.get_latest_metric(user_id=user_id)
    if not metric:
        raise NotFoundError("No body metrics found for this user")
    return metric


@router.put("/{user_id}/{metric_id}", response_model=BodyMetricResponse)
async def update_body_metric(
    user_id: int,
    metric_id: int,
    data: BodyMetricUpdate,
    actor: str = Depends(require_staff_actor),
    service: BodyMetricsService = Depends(get_body_metrics_service)
):
    """
    Update an existing body metric entry.

    Recalculates BMI, body fat %, and VFA based on updated values.

    Args:
        user_id: The user ID
        metric_id: The metric record ID
        data: Updated body metric data

    Returns:
        The updated body metric with recalculated BMI, body fat %, and VFA
    """
    try:
        metric = await service.update_metric(user_id=user_id, metric_id=metric_id, data=data)

        if not metric:
            raise NotFoundError("Body metric not found")

        return metric

    except (NotFoundError, ValidationError):
        raise
    except ValueError as e:
        raise ValidationError(str(e)) from e
    except Exception:
        raise


@router.delete("/{user_id}/{metric_id}", status_code=204)
async def delete_body_metric(
    user_id: int,
    metric_id: int,
    actor: str = Depends(require_staff_actor),
    service: BodyMetricsService = Depends(get_body_metrics_service)
):
    """
    Delete a body metric entry.

    Args:
        user_id: The user ID
        metric_id: The metric record ID

    Returns:
        204 No Content on success
    """
    deleted = await service.delete_metric(metric_id=metric_id, user_id=user_id)
    if not deleted:
        raise NotFoundError("Body metric not found")
