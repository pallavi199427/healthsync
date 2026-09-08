import logging
from typing import Dict, Any, List

logger = logging.getLogger(__name__)


def extract_energy_parameters(row: Dict[str, Any]) -> Dict[str, Any]:
    """
    Extract raw energy-related parameters from daily_metrics row.
    """
    return {
        "date": row.get("date_yyyymmdd"),
        "updated_at": row.get("updated_at"),
        "protein": row.get("protein_total_g") or 0,
        "carbs": row.get("carbs_total_g") or 0,
        "fats": row.get("fat_total_g") or 0,
        "intake_total": row.get("energy_intake_total_kcal"),
        "burn_total": row.get("energy_expended_total_kcal"),
        "burn_active": row.get("energy_expended_active_kcal") or 0,
        "burn_basal": row.get("energy_expended_basal_kcal") or 0,
        "steps_total": row.get("steps_total") or 0,
        "hrv_avg": row.get("hrv") or None,
    }


def attach_meal_parameters(params: Dict[str, Any], meals: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Extend extracted energy params with meals.
    """
    params["meals"] = [
        {
            "meal_id": m.get("meal_id"),
            "ts": m.get("ts"),  # should be a datetime from DB
            "calories": m.get("calories") or 0,
            "protein": m.get("protein_g") or 0,
            "carbs": m.get("carbs_g") or 0,
            "fats": m.get("fat_g") or 0,
        }
        for m in meals
    ]
    logger.debug(f"Attached meal parameters: {params}")
    return params
