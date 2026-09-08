# server/src/routes/nutrition.py
from __future__ import annotations

import time
import os
import sys
import uuid
import logging
from typing import Optional, Union
from datetime import datetime, timezone

# Import worker from food_worker package
_food_worker_path = '/opt/healthsync'
if _food_worker_path not in sys.path:
    sys.path.insert(0, _food_worker_path)

from food_worker.worker import process_user_meals

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Depends, Query, UploadFile, File, Form, BackgroundTasks
from ..constants import api_path
from psycopg import AsyncConnection
from botocore.exceptions import ClientError
from starlette.status import HTTP_201_CREATED

from ..cognito_auth import Actor
from ..services.daily_metrics_service import fetch_daily_metrics
from .deps import get_actor, require_patient_access, get_health_repo, get_nutrition_repo, get_user_repo
from ..db import get_db
from ..exceptions import AuthorizationError, ExternalAPIError, HealthSyncError, ValidationError
from ..schemas.nutrition import MealsUpsertItem, MealNutrientItem, UpsertMealNutrientsRequest, FoodItemDetail
from ..repositories import HealthRepository, NutritionRepository, UserRepository
from ..compute.local_engine import LocalEngine
from ..core.s3 import upload_fileobj, build_s3_url
from ..services.compute_trigger import trigger_compute
from ..services.food_iq_service import compute_food_iq
from ..config import COMPUTE_MODE_DEFAULT, COMPUTE_AWAIT_MS_DEFAULT
from ..utils.time_utils import yyyymmdd_from_ts, resolve_user_tz
from ..utils.file_validation import validate_food_image, get_file_extension
from ..settings import settings
from psycopg import rows
from starlette.concurrency import run_in_threadpool

router = APIRouter(prefix=api_path("nutrition"), tags=["nutrition"])


async def _run_meal_processing(user_id: str) -> None:
    logger.info("Triggering immediate meal processing for user %s", user_id)
    await run_in_threadpool(process_user_meals, int(user_id))


@router.post("/meals")
async def upsert_meals(
    background_tasks: BackgroundTasks,
    items: list[MealsUpsertItem],
    actor: Actor = Depends(get_actor),
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    user_repo: UserRepository = Depends(get_user_repo),
    compute_mode: Optional[str] = Query(None, description="none | async | local_blocking"),
    await_compute_ms: Optional[int] = Query(None, ge=0, description="Max ms to block for local compute"),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    x_user_id = actor.id
    await user_repo.ensure_user(x_user_id)
    now = datetime.now(timezone.utc)

    touched_days = await nutrition_repo.upsert_meals(x_user_id, [i.model_dump() for i in items], now)

    runner = LocalEngine(health_repo)
    compute_meta = await trigger_compute(
        user_id=x_user_id,
        days=touched_days,
        mode=compute_mode or COMPUTE_MODE_DEFAULT,
        await_ms=await_compute_ms or COMPUTE_AWAIT_MS_DEFAULT,
        runner=runner,
    )

    metrics_rows = await health_repo.get_metrics_for_days(x_user_id, sorted(list(touched_days)))
    metrics_out = []
    for m in metrics_rows:
        base = {
            "date": f"{m['dateYYYYMMDD']//10000:04d}-{(m['dateYYYYMMDD']%10000)//100:02d}-{m['dateYYYYMMDD']%100:02d}",
            "date_yyyymmdd": m["dateYYYYMMDD"],
            "metric": m["metric"],
            "version": m.get("version", 1),   # ✅ safe fallback
        }
        if m["metric"] == "energy":
          base["todayMetrics"] = m.get("todayMetrics")
          base["macros"] = m.get("macros")
          base["dailyFlow"] = m.get("dailyFlow")
        else:
             base["value"] = m["value"]

        metrics_out.append(base)

    daily_metrics = await fetch_daily_metrics(
        health_repo, nutrition_repo, x_user_id, sorted(list(touched_days)), None, latest_only=True
    )

    background_tasks.add_task(_run_meal_processing, x_user_id)

    return daily_metrics



@router.post("/meals/{mealId}/nutrients")
async def upsert_meal_nutrients(
    mealId: str,
    request_body: Union[UpsertMealNutrientsRequest, list[MealNutrientItem]],
    actor: Actor = Depends(get_actor),
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    user_repo: UserRepository = Depends(get_user_repo),
    compute_mode: Optional[str] = Query(None, description="none | async | local_blocking"),
    await_compute_ms: Optional[int] = Query(None, ge=0, description="Max ms to block for local compute"),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    x_user_id = actor.id
    # Normalise dual request formats
    if isinstance(request_body, list):
        items, food_items = request_body, None
    else:
        items, food_items = request_body.items, request_body.food_items

    await nutrition_repo.upsert_nutrients(mealId, x_user_id, items, food_items)

    meal_ts_dt = await nutrition_repo.get_meal_timestamp(x_user_id, mealId)
    if not meal_ts_dt:
        return {"ok": True, "touched_days": [], "metrics": []}

    tz_name = await resolve_user_tz(user_repo, x_user_id)
    day = yyyymmdd_from_ts(int(meal_ts_dt.timestamp()), tz_name=tz_name)

    runner = LocalEngine(health_repo)
    compute_meta = await trigger_compute(
        user_id=x_user_id,
        days={day},
        mode=compute_mode or COMPUTE_MODE_DEFAULT,
        await_ms=await_compute_ms or COMPUTE_AWAIT_MS_DEFAULT,
        runner=runner,
    )

    return {"ok": True, "touched_days": [day], "compute": compute_meta}


@router.post("/meals/upload", status_code=HTTP_201_CREATED)
async def upload_meal_with_photo(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    actor: Actor = Depends(get_actor),
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    user_repo: UserRepository = Depends(get_user_repo),
    ts: Optional[str] = Form(None),
    tag: Optional[str] = Form(None),
    note: Optional[str] = Form(None),
    compute_mode: Optional[str] = Query(None, description="none | async | local_blocking"),
    await_compute_ms: Optional[int] = Query(None, ge=0, description="Max ms to block for local compute"),
):
    """
    Combined endpoint: Upload photo + create meal in ONE request.

    This is a convenience endpoint that combines:
    1. POST /v1/s3/upload (upload photo to S3)
    2. POST /v1/nutrition/meals (create meal record)
    3. Auto-generates mealId and timestamp for simplicity

    Request (multipart/form-data):
        Required:
        - file: Image file (JPEG, PNG, HEIC, WebP)
        - Authorization: Bearer <patient access token>

        Optional:
        - ts: ISO-8601 timestamp (e.g., "2025-10-16T06:14:13Z")
              If not provided, server uses current time.
              Useful for logging meals eaten in the past.
        - tag: Meal type (breakfast/lunch/dinner/snack)
        - note: Free text note about the meal

        Auto-generated by server:
        - mealId: Server generates unique ID (e.g., "meal-a1b2c3d4e5f6")
        - ts: Defaults to server's current UTC time if not provided

    Response:
        - metrics: Daily nutrition metrics (same format as /v1/health/metrics/daily)

    Examples:
        # Minimal - just send photo (most common case)
        curl -X POST http://localhost:8000/v1/nutrition/meals/upload \
          -H "Authorization: Bearer <token>" \
          -F "file=@photo.jpg"

        # With optional metadata
        curl -X POST http://localhost:8000/v1/nutrition/meals/upload \
          -H "Authorization: Bearer <token>" \
          -F "file=@photo.jpg" \
          -F "tag=breakfast" \
          -F "note=Healthy breakfast"

        # Log past meal with custom timestamp
        curl -X POST http://localhost:8000/v1/nutrition/meals/upload \
          -H "Authorization: Bearer <token>" \
          -F "file=@photo.jpg" \
          -F "ts=2025-10-16T08:00:00Z" \
          -F "tag=breakfast"
    """
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    x_user_id = actor.id
    await user_repo.ensure_user(x_user_id)

    try:
        # Step 1: Validate and upload photo to S3
        validate_food_image(file)

        # Generate unique filename with pattern: userid_timestamp_uuid.jpg
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        file_uuid = str(uuid.uuid4())[:8]
        file_ext = get_file_extension(file.filename)
        unique_filename = f"{x_user_id}_{timestamp}_{file_uuid}{file_ext}"

        # S3 key: food_log/{user_id}/{filename}
        s3_key = f"food_log/{x_user_id}/{unique_filename}"

        # Upload to S3
        image_url = upload_fileobj(file.file, s3_key, file.content_type or 'image/jpeg')

        # Track upload in food_log database
        file_size = file.size if hasattr(file, 'size') else None
        await nutrition_repo.insert_food_log(
            user_id=int(x_user_id),
            original_filename=file.filename,
            s3_key=s3_key,
            s3_url=image_url,
            file_size=file_size,
            content_type=file.content_type
        )

        # Step 2: Create meal record with the uploaded image URL
        now = datetime.now(timezone.utc)

        # Auto-generate meal ID
        meal_id = f"meal-{uuid.uuid4().hex[:12]}"

        # Use provided timestamp or default to now
        if ts:
            meal_ts = datetime.fromisoformat(ts.replace('Z', '+00:00'))
        else:
            meal_ts = now

        meal_data = {
            "mealId": meal_id,
            "ts": meal_ts,
            "tag": tag,
            "imageUrl": image_url,
            "note": note
        }

        touched_days = await nutrition_repo.upsert_meals(x_user_id, [meal_data], now)

        # Step 3: Trigger nutrition computation
        runner = LocalEngine(health_repo)
        compute_meta = await trigger_compute(
            user_id=x_user_id,
            days=touched_days,
            mode=compute_mode or COMPUTE_MODE_DEFAULT,
            await_ms=await_compute_ms or COMPUTE_AWAIT_MS_DEFAULT,
            runner=runner,
        )

        # Step 4: Fetch and return metrics
        daily_metrics = await fetch_daily_metrics(
            health_repo, nutrition_repo, x_user_id, sorted(list(touched_days)), None, latest_only=True
        )

        background_tasks.add_task(_run_meal_processing, x_user_id)

        return daily_metrics

    except HealthSyncError:
        raise
    except ClientError as e:
        logger.exception("S3 upload failed")
        raise ExternalAPIError(f"S3 upload failed: {e}")
    except Exception as e:
        logger.exception("Upload failed")
        raise


def _is_valid_yyyymmdd(d: int) -> bool:
    """Basic validation for YYYYMMDD format"""
    if d < 19000101 or d > 21001231:
        return False
    year = d // 10000
    month = (d % 10000) // 100
    day = d % 100
    return 1 <= month <= 12 and 1 <= day <= 31


@router.get("/meals")
async def get_meals(
    user_id: int = Query(..., description="Patient user ID to fetch meals for"),
    actor: Actor = Depends(require_patient_access),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    date: Optional[int] = Query(None, description="Single date as YYYYMMDD (e.g., 20251018)"),
    start_date: Optional[int] = Query(None, description="Start date as YYYYMMDD"),
    end_date: Optional[int] = Query(None, description="End date as YYYYMMDD"),
):
    """
    Fetch meals for a user with complete details including nutrients and food items.

    All timestamps returned in UTC. Client should convert to local timezone.

    Query Patterns:
    - Single date: ?date=20251018
    - Date range: ?start_date=20251001&end_date=20251018
    - Default (no params): Last 7 days

    Response includes:
    - meal_id: Unique meal identifier
    - timestamp: UTC timestamp (ISO 8601)
    - image_url: S3 photo URL
    - nutrients: Complete breakdown (calories, macros)
    - food_items: AI-detected food items with details
    - is_processed: Whether AI analysis is complete
    """
    x_user_id = str(user_id)
    # Determine date range
    if date:
        # Single date query
        days = [date]
        query_info = {"date": date}
    elif start_date and end_date:
        # Date range query - generate all days between start and end
        if start_date > end_date:
            start_date, end_date = end_date, start_date

        # Generate days using simple iteration
        days = []
        current = start_date
        while current <= end_date:
            if _is_valid_yyyymmdd(current):
                days.append(current)
            # Move to next day
            year = current // 10000
            month = (current % 10000) // 100
            day = current % 100
            day += 1
            if day > 31:  # Simple overflow, will be filtered by validation
                day = 1
                month += 1
            if month > 12:
                month = 1
                year += 1
            current = year * 10000 + month * 100 + day

            # Safety break to avoid infinite loop
            if len(days) > 1000:
                break

        query_info = {"start_date": start_date, "end_date": end_date}
    else:
        # Default: last 7 days
        from datetime import datetime, timezone, timedelta
        now = datetime.now(timezone.utc)
        days = []
        for i in range(7):
            day_dt = now - timedelta(days=i)
            days.append(day_dt.year * 10000 + day_dt.month * 100 + day_dt.day)
        query_info = {"default": "last_7_days", "days": sorted(days)}

    # Fetch meals
    meals_by_day = await nutrition_repo.get_meals_for_days(x_user_id, days)

    # Flatten meals from all days and transform to response format
    all_meals = []
    for day_meals in meals_by_day.values():
        for meal in day_meals:
            all_meals.append({
                "meal_id": meal["meal_id"],
                "user_id": meal["user_id"],
                "timestamp": meal["ts"],  # Already datetime object in UTC
                "date_yyyymmdd": meal["date_yyyymmdd"],
                "tag": meal.get("tag"),
                "image_url": meal.get("image_url"),
                "note": meal.get("note"),
                "is_processed": meal["is_processed"],
                "nutrients": {
                    "calories": meal.get("calories"),
                    "protein_g": meal.get("protein_g"),
                    "carbs_g": meal.get("carbs_g"),
                    "fiber_g": meal.get("fiber_g"),
                    "sugar_g": meal.get("sugar_g"),
                    "fat_g": meal.get("fat_g"),
                    "sat_fat_g": meal.get("sat_fat_g"),
                    "unsat_fat_g": meal.get("unsat_fat_g"),
                },
                "food_items": meal.get("food_items"),
                "service": meal.get("service"),
                "meal_updated_at": meal["meal_updated_at"]
            })

    # Sort by timestamp ascending
    all_meals.sort(key=lambda m: m["timestamp"])

    return {
        "meals": all_meals,
        "total_count": len(all_meals),
        "query": query_info
    }


@router.get("/users/{user_id}/food-iq")
async def get_food_iq(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    timezone_str: Optional[str] = Query("Asia/Kolkata", description="Timezone", alias="timezone"),
    actor: Actor = Depends(require_patient_access),
):
    from datetime import timedelta

    if not start_date or not end_date:
        end_dt = datetime.now(timezone.utc)
        start_dt = end_dt - timedelta(days=30)
    else:
        start_dt = datetime.fromisoformat(start_date).replace(tzinfo=timezone.utc)
        end_dt = datetime.fromisoformat(end_date).replace(tzinfo=timezone.utc)

    days: list[int] = []
    cur = start_dt
    while cur <= end_dt and len(days) <= 60:
        days.append(cur.year * 10000 + cur.month * 100 + cur.day)
        cur += timedelta(days=1)

    meals_by_day = await nutrition_repo.get_meals_for_days(user_id, days)
    all_meals = [m for day_meals in meals_by_day.values() for m in day_meals]
    if not all_meals:
        return {"items": []}

    st_date_str = f"{days[0]//10000:04d}-{(days[0]%10000)//100:02d}-{days[0]%100:02d}"
    en_date_str = f"{days[-1]//10000:04d}-{(days[-1]%10000)//100:02d}-{days[-1]%100:02d}"
    glucose_result = await health_repo.get_glucose_readings(
        user_id=user_id,
        start_date=st_date_str,
        end_date=en_date_str,
        limit=None,
        timezone_str=timezone_str,
    )
    readings = glucose_result.get("readings", [])

    return {"items": compute_food_iq(all_meals, readings)}
