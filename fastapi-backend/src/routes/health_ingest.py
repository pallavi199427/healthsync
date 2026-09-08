from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional, List

from fastapi import APIRouter, Depends, Query

from ..cognito_auth import Actor
from ..exceptions import AuthorizationError, ValidationError
from ..schemas.health import UploadBody, MetricsUpsertBody
from ..repositories import HealthRepository, NutritionRepository, UserRepository
from .deps import get_actor, require_staff_actor, require_patient_access, get_health_repo, get_nutrition_repo, get_user_repo
from ..compute.local_engine import LocalEngine
from ..services.compute_trigger import trigger_compute
from ..config import COMPUTE_MODE_DEFAULT, COMPUTE_AWAIT_MS_DEFAULT
from ..constants import api_path
from ..services.daily_metrics_service import fetch_daily_metrics

router = APIRouter(prefix=api_path("health"), tags=["health"])


@router.post("/samples/upload")
async def upload_samples(
    body: UploadBody,
    actor: Actor = Depends(get_actor),
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    user_repo: UserRepository = Depends(get_user_repo),
    compute_mode: Optional[str] = Query(None, description="none | async | local_blocking"),
    await_compute_ms: Optional[int] = Query(None, ge=0, description="Max ms to block for local compute"),
):
    """
    Raw-only ingest of health samples.
    - Persists raw streams (idempotent).
    - Triggers daily metric compute (per compute_mode).
    - Returns **latest daily metrics for today only**.
    """
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    x_user_id = actor.id
    await user_repo.ensure_user(x_user_id)
    now = datetime.now(timezone.utc)

    samples = [s.model_dump() for s in body.samples]
    try:
        await health_repo.ingest_raw(x_user_id, samples, now)
    except ValueError as e:
        msg = str(e)
        if "unsupported_type" in msg:
            bad_types = sorted({s["type"] for s in samples})
            return {"ok": False, "error": "unsupported_types", "types": bad_types}
        raise

    runner = LocalEngine(health_repo)
    today_yyyymmdd = int(now.strftime("%Y%m%d"))
    await trigger_compute(
        user_id=x_user_id,
        days=[today_yyyymmdd],
        mode=compute_mode or COMPUTE_MODE_DEFAULT,
        await_ms=await_compute_ms or COMPUTE_AWAIT_MS_DEFAULT,
        runner=runner,
    )

    return await fetch_daily_metrics(
        health_repo,
        nutrition_repo,
        x_user_id,
        days=[today_yyyymmdd],
        since=None,
        latest_only=True,
    )


@router.get("/metrics/daily")
async def get_daily_metrics(
    user_id: int = Query(..., description="Patient user ID to fetch metrics for"),
    actor: Actor = Depends(require_patient_access),
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    since: Optional[int] = Query(
        None, description="Unix seconds; return rows with updated_at >= since"
    ),
    days: Optional[List[int]] = Query(
        None, description="Filter by specific YYYYMMDD days (e.g. 20250819)."
    ),
    latest_only: bool = Query(
        False, description="If true, return only the latest version per day."
    ),
):
    return await fetch_daily_metrics(health_repo, nutrition_repo, str(user_id), days, since, latest_only)


@router.post("/metrics/daily")
async def upsert_metrics(
    body: MetricsUpsertBody,
    actor: Actor = Depends(get_actor),
    health_repo: HealthRepository = Depends(get_health_repo),
):
    """Upsert a batch of daily metrics for the caller's own account."""
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    rows = [r.model_dump() for r in body.rows]
    await health_repo.upsert_metrics(actor.id, rows)
    return {"ok": True, "upserted": len(rows)}


@router.post("/compute")
async def recompute_metrics(
    actor: Actor = Depends(get_actor),
    health_repo: HealthRepository = Depends(get_health_repo),
    days: List[int] = Query(..., description="YYYYMMDD days to recompute, e.g. ?days=20260314&days=20260315"),
):
    """Recompute daily metrics for the caller's own account on specified days."""
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    runner = LocalEngine(health_repo)
    result = await runner.run_for_days(actor.id, days)
    return {"ok": True, **result}


@router.get("/users/batch/glucose")
async def get_batch_glucose_readings(
    health_repo: HealthRepository = Depends(get_health_repo),
    user_ids: str = Query(..., description="Comma-separated list of user IDs (e.g., '224,238,166')"),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return per user"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation (e.g., 'Asia/Kolkata'). Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    """
    Batch fetch glucose (CGM) readings for multiple users in a single request.

    Returns a dictionary mapping user_id to their glucose data:
    {
      "224": { "readings": [...], "count": 150 },
      "238": { "readings": [...], "count": 142 }
    }
    """
    import asyncio

    user_id_list = [uid.strip() for uid in user_ids.split(',') if uid.strip()]

    if not user_id_list:
        raise ValidationError("No valid user IDs provided")
    if len(user_id_list) > 100:
        raise ValidationError("Maximum 100 user IDs allowed per batch request")

    if date:
        start_date = date
        end_date = date

    async def fetch_user_glucose(user_id: str):
        try:
            data = await health_repo.get_glucose_readings(
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                limit=limit,
                timezone_str=timezone,
            )
            return user_id, data, None
        except Exception as e:
            return user_id, None, str(e)

    results = await asyncio.gather(*[fetch_user_glucose(uid) for uid in user_id_list])

    result = {}
    errors = {}
    for user_id, data, error in results:
        if error:
            errors[user_id] = error
        else:
            result[user_id] = data

    response = {"data": result}
    if errors:
        response["errors"] = errors
    return response
