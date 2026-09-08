from typing import Dict, Any, List
from datetime import timezone, timedelta, datetime
from dateutil import parser
from .energy_utils import extract_energy_parameters
from .nutrition_targets import get_nutrition_targets 

# Define IST timezone
IST = timezone(timedelta(hours=5, minutes=30))


def ensure_datetime(ts: Any):
    """
    Ensure timestamp is a datetime object.
    Handles both str (ISO) and datetime inputs. Returns None if ts is None.
    """
    if ts is None:
        return None
    if isinstance(ts, str):
        return parser.isoparse(ts)
    return ts


def attach_meal_parameters(params: Dict[str, Any], meals: List[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Attach meals to params dict, default to empty list if None.
    """
    params["meals"] = meals or []
    return params


async def build_energy_metrics(
    row: Dict[str, Any],
    meals: List[Dict[str, Any]] = None,
    activities: List[Dict[str, Any]] = None,
    repo = None,
    user_id: str = None
) -> Dict[str, Any]:
    """
    Build the 'energy' metric row using meals and activity logs.
    Distributes burn per hour: basal + activity.

    Args:
        row: Daily metrics row data
        meals: List of meal dictionaries
        activities: List of activity dictionaries
        repo: Repository instance for fetching nutrition targets
        user_id: User ID for fetching personalized targets
    """

    params = extract_energy_parameters(row)
    params = attach_meal_parameters(params, meals)
    meals_list = params.get("meals", [])

    # Get dynamic nutrition targets using 3-tier fallback
    if repo and user_id:
        targets = await get_nutrition_targets(repo, user_id)
    else:
        # Fallback to defaults if repo/user_id not provided
        from .nutrition_targets import _get_defaults
        targets = _get_defaults()

    # --- Total intake from meals ---
    intake_total = sum((meal.get("calories") or 0) for meal in meals_list)

    # --- Basal & active burn ---
    basal_total = params.get("burn_basal") or 0
    basal_per_hour = basal_total / 24

    activity_burn_by_hour = [0] * 24

    for activity in activities or []:
        if not activity.get("start_ts") or not activity.get("end_ts"):
            continue  # skip invalid activity rows

        start_ts = ensure_datetime(activity["start_ts"]).astimezone(IST)
        end_ts = ensure_datetime(activity["end_ts"]).astimezone(IST)
        kcal = activity.get("kcal") or 0


        # Handle single timestamp activity
        if start_ts == end_ts:
            activity_burn_by_hour[start_ts.hour] += kcal
            continue

        # Spread kcal across all hours covered
        current = start_ts
        total_hours = max(1, int((end_ts - start_ts).total_seconds() // 3600))
        kcal_per_hour = kcal / total_hours

        while current < end_ts:
            activity_burn_by_hour[current.hour] += kcal_per_hour
            current += timedelta(hours=1)

    # --- Calculate CURRENT burn (so far today) vs PROJECTED burn (full day) ---
    # Get current hour in IST (using existing timezone)
    current_hour = datetime.now(IST).hour

    # Current burn = basal burned SO FAR + activities SO FAR (from hour 0 to current_hour)
    current_basal_burn = basal_per_hour * current_hour
    current_activity_burn = sum(activity_burn_by_hour[0:current_hour])
    current_burn_total = current_basal_burn + current_activity_burn

    # Projected burn = full day basal + all activities
    projected_burn_total = basal_total + sum(activity_burn_by_hour)

    # --- Today metrics ---
    today_metrics = {
        "currentIntake": intake_total,
        "currentBurn": round(current_burn_total, 2),
        "projectedIntake": targets.projected_intake_kcal,
        "projectedBurn": round(projected_burn_total, 2),
        "currentDeficit": round(current_burn_total - intake_total, 2),
        "projectedDeficit": round(projected_burn_total - targets.projected_intake_kcal, 2),
    }

    # --- Macros (using dynamic targets from 3-tier fallback) ---
    macros = {
        "protein": {
            "current": sum((meal.get("protein_g") or 0) for meal in meals_list),
            "goal": targets.protein_goal_g,
            "target": targets.protein_target_g,
        },
        "carbs": {
            "current": sum((meal.get("carbs_g") or 0) for meal in meals_list),
            "goal": targets.carbs_goal_g,
            "target": targets.carbs_target_g,
        },
        "fats": {
            "current": sum((meal.get("fat_g") or 0) for meal in meals_list),
            "goal": targets.fats_goal_g,
            "target": targets.fats_target_g,
        },
    }

    # --- Daily flow (hourly) ---
    flow_data = []
    for hour in range(24):
        # Intake for this hour
        intake = sum(
            (meal.get("calories") or 0)
            for meal in meals_list
            if ensure_datetime(meal["ts"]) is not None and ensure_datetime(meal["ts"]).astimezone(IST).hour == hour
        )
        # Burn = basal + activity
        burn = basal_per_hour + activity_burn_by_hour[hour]
        flow_data.append(
            {"hour": hour, "intake": round(intake, 2), "burn": round(burn, 2)}
        )

    # --- Extras ---
    extras = {
        "calorieSpent": params.get("steps_total", 0),
        "hrv": params.get("hrv_avg", 0),
    }

    return {
        "dateYYYYMMDD": params.get("date"),
        "metric": "energy",
        "value": None,
        "version": row.get("version", 1),
        "todayMetrics": today_metrics,
        "macros": macros,
        "dailyFlow": {"data": flow_data},
        "extras": extras,
        "updatedAt": params.get("updated_at"),
    }
