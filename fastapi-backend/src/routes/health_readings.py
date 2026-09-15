from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, Query

from ..exceptions import ValidationError, InternalServerError
from ..repositories import HealthRepository
from .deps import get_health_repo, require_staff_actor
from ..constants import api_path

router = APIRouter(prefix=api_path("health"), tags=["health"])
logger = logging.getLogger(__name__)

_READINGS_CONFIG = {
    "glucose": {"method": "get_glucose_readings"},
    "heart-rate": {"method": "get_heart_rate_readings"},
    "hrv": {"method": "get_hrv_readings"},
    "spo2": {"method": "get_spo2_readings"},
    "respiratory-rate": {"method": "get_respiratory_rate_readings"},
    "blood-pressure": {"method": "get_blood_pressure_readings"},
    "steps": {"method": "get_steps_readings"},
    "energy": {"method": "get_energy_readings"},
    "distance": {"method": "get_distance_readings"},
    "sleep": {"method": "get_sleep_readings"},
    "temperature": {"method": "get_temperature_readings"},
}

_DATE_PARAMS = dict(
    date=(Optional[str], Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$")),
    start_date=(Optional[str], Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$")),
    end_date=(Optional[str], Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$")),
    limit=(Optional[int], Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)")),
    timezone=(Optional[str], Query(None, description="Timezone for date interpretation (e.g., 'Asia/Kolkata'). Defaults to UTC.")),
)


async def _fetch_readings_generic(
    metric_type: str,
    user_id: str,
    health_repo: HealthRepository,
    date: Optional[str],
    start_date: Optional[str],
    end_date: Optional[str],
    limit: Optional[int],
    timezone: Optional[str],
):
    if date:
        start_date = date
        end_date = date
    try:
        method_name = _READINGS_CONFIG[metric_type]["method"]
        repo_method = getattr(health_repo, method_name)
        return await repo_method(
            user_id=user_id,
            start_date=start_date,
            end_date=end_date,
            limit=limit,
            timezone_str=timezone,
        )
    except ValueError as e:
        raise ValidationError(str(e)) from e
    except Exception as e:
        raise InternalServerError(f"Failed to fetch {metric_type} readings") from e


@router.get("/users/{user_id}/glucose")
async def get_glucose_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("glucose", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/agp")
async def get_agp_data(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 30 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    interval_minutes: Optional[int] = Query(60, ge=15, le=240, description="Time bucket size in minutes (default: 60)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    """
    Fetch pre-computed AGP (Ambulatory Glucose Profile) data for a specific user.
    Returns percentile bands (10th, 25th, median, 75th, 90th) for each time bucket.
    Results are cached for 5 minutes.
    """
    from ..utils.agp_calculator import calculate_agp
    from ..utils.cache import agp_cache, make_cache_key

    cache_key = make_cache_key('agp', user_id, start_date, end_date, interval_minutes, timezone)
    if cache_key in agp_cache:
        logger.debug(f"Cache hit: AGP for user {user_id}")
        return agp_cache[cache_key]

    try:
        glucose_result = await health_repo.get_glucose_readings(
            user_id=user_id,
            start_date=start_date,
            end_date=end_date,
            limit=None,
            timezone_str=timezone,
        )
        readings = glucose_result.get('readings', [])
        agp_data = calculate_agp(readings, interval_minutes)
        response = {
            "user_id": user_id,
            "startDate": glucose_result.get('start_date'),
            "endDate": glucose_result.get('end_date'),
            "intervalMinutes": interval_minutes,
            "timePoints": agp_data['timePoints'],
            "percentiles": agp_data['percentiles'],
            "stats": agp_data['stats'],
        }
        agp_cache[cache_key] = response
        return response
    except ValueError as e:
        raise ValidationError(str(e)) from e
    except Exception as e:
        raise InternalServerError("Failed to calculate AGP data") from e


@router.get("/users/{user_id}/glucose-metrics")
async def get_glucose_metrics(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 30 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    timezone: Optional[str] = Query("Asia/Kolkata", description="Timezone for date interpretation (defaults to Asia/Kolkata)"),
    include_details: Optional[bool] = Query(True, description="Include detailed dip and spike information (default: true)"),
    actor: str = Depends(require_staff_actor),
):
    """
    Fetch comprehensive glucose metrics including TIR, dips, CV, NAUC, and meal spikes.
    Results are cached for 5 minutes.
    """
    from ..utils.glucose_metrics_calculator import (
        calculate_time_in_range,
        detect_glucose_dips,
        calculate_average_and_cv,
        calculate_nauc,
        detect_meal_spikes,
    )
    from ..utils.cache import glucose_metrics_cache, make_cache_key

    cache_key = make_cache_key('glucose_metrics', user_id, start_date, end_date, timezone, include_details)
    if cache_key in glucose_metrics_cache:
        logger.debug(f"Cache hit: Glucose metrics for user {user_id}")
        return glucose_metrics_cache[cache_key]

    try:
        glucose_result = await health_repo.get_glucose_readings(
            user_id=user_id,
            start_date=start_date,
            end_date=end_date,
            limit=None,
            timezone_str=timezone,
        )
        readings = glucose_result.get('readings', [])

        if not readings:
            empty_response = {
                "user_id": user_id,
                "startDate": glucose_result.get('start_date'),
                "endDate": glucose_result.get('end_date'),
                "timezone": timezone,
                "timeInRange": {"overall": {}, "daily": []},
                "glucoseDips": {"overall": {}, "daily": [], "details": []},
                "averageGlucose": {"overall": {}, "daily": []},
                "nauc": {"overall": 0, "daily": []},
                "mealSpikes": {"overall": {}, "daily": [], "details": []},
            }
            glucose_metrics_cache[cache_key] = empty_response
            return empty_response

        tir_data = calculate_time_in_range(readings)
        dips_data = detect_glucose_dips(readings)
        avg_cv_data = calculate_average_and_cv(readings)
        nauc_data = calculate_nauc(readings)
        spikes_data = detect_meal_spikes(readings)

        response = {
            "user_id": user_id,
            "startDate": glucose_result.get('start_date'),
            "endDate": glucose_result.get('end_date'),
            "timezone": timezone,
            "timeInRange": tir_data,
            "glucoseDips": dips_data if include_details else {"overall": dips_data["overall"], "daily": dips_data["daily"]},
            "averageGlucose": avg_cv_data,
            "nauc": nauc_data,
            "mealSpikes": spikes_data if include_details else {"overall": spikes_data["overall"], "daily": spikes_data["daily"]},
        }
        glucose_metrics_cache[cache_key] = response
        return response
    except ValueError as e:
        raise ValidationError(str(e)) from e
    except Exception as e:
        raise InternalServerError("Failed to calculate glucose metrics") from e


@router.get("/users/{user_id}/heart-rate")
async def get_heart_rate_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("heart-rate", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/hrv")
async def get_hrv_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("hrv", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/spo2")
async def get_spo2_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("spo2", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/respiratory-rate")
async def get_respiratory_rate_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("respiratory-rate", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/blood-pressure")
async def get_blood_pressure_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("blood-pressure", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/steps")
async def get_steps_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("steps", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/energy")
async def get_energy_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("energy", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/distance")
async def get_distance_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("distance", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/sleep")
async def get_sleep_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("sleep", user_id, health_repo, date, start_date, end_date, limit, timezone)


@router.get("/users/{user_id}/temperature")
async def get_temperature_readings(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    date: Optional[str] = Query(None, description="Single date in YYYY-MM-DD format", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    start_date: Optional[str] = Query(None, description="Start date in YYYY-MM-DD format (defaults to 7 days ago)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    end_date: Optional[str] = Query(None, description="End date in YYYY-MM-DD format (defaults to today)", regex="^\\d{4}-\\d{2}-\\d{2}$"),
    limit: Optional[int] = Query(None, ge=1, le=10000, description="Maximum number of readings to return (1-10000)"),
    timezone: Optional[str] = Query(None, description="Timezone for date interpretation. Defaults to UTC."),
    actor: str = Depends(require_staff_actor),
):
    return await _fetch_readings_generic("temperature", user_id, health_repo, date, start_date, end_date, limit, timezone)
