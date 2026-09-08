import os

# constants.py

API_VERSION = os.getenv("API_VERSION", "v1").strip("/")
API_PREFIX = f"/{API_VERSION}"


def api_path(path: str = "") -> str:
    """Build a versioned API path from a resource path."""
    if not path:
        return API_PREFIX
    return f"{API_PREFIX}/{path.lstrip('/')}"

METRIC_UNITS = {
    "carbs_total_g": "g",
    "fat_total_g": "g",
    "protein_total_g": "g",
    "fiber_total_g": "g",
    "sugar_total_g": "g",
    "energy_intake_total_kcal": "kcal",
    "meal_count": "count",
    "steps_total": "steps",
    "distance_total_m": "m",
    "energy_expended_active_kcal": "kcal",
    "energy_expended_basal_kcal": "kcal",
    "energy_expended_total_kcal": "kcal",
    "rhr": "bpm",
    "hrv": "ms",
    "stress_index": "index",
    "systolic_bp": "mmHg",
    "diastolic_bp": "mmHg",
    "spo2": "%",
    "temperature": "°C",
    "sleep_total_minutes": "minutes",
    "sleep_deep_minutes": "minutes",
    "sleep_light_minutes": "minutes",
    "sleep_rem_minutes": "minutes",
    "sleep_score": "index",
    "glucose_value": "mg/dL",
    "glucose_low": "mg/dL",
    "glucose_high": "mg/dL",
    "fbs_value": "mg/dL",
    "ehba1c_value": "%",
    "gss_day": "%",
    "gss_night": "%",
    "insulin_sensitivity": "%",
    "insulin_production": "%"

}

METRIC_LABELS = {
    "carbs_total_g": "Carbs",
    "fat_total_g": "Fats",
    "protein_total_g": "Protein",
    "fiber_total_g": "Fiber",
    "sugar_total_g": "Sugar",
    "energy_intake_total_kcal": "Energy Intake",
    "meal_count": "Meals",
    "steps_total": "Steps",
    "distance_total_m": "Distance",
    "energy_expended_active_kcal": "Active Energy",
    "energy_expended_basal_kcal": "Basal Energy",
    "energy_expended_total_kcal": "Total Energy",
    "rhr": "Resting HR",
    "hrv": "HRV",
    "stress_index": "Stress Index",
    "systolic_bp": "Systolic BP",
    "diastolic_bp": "Diastolic BP",
    "spo2": "SpO₂",
    "temperature": "Body Temperature",
    "sleep_total_minutes": "Sleep (Total)",
    "sleep_deep_minutes": "Sleep (Deep)",
    "sleep_light_minutes": "Sleep (Light)",
    "sleep_rem_minutes": "Sleep (REM)",
    "sleep_score": "Sleep Score",
    "glucose_value": "Glucose",
    "glucose_low": "Glucose (Low)",
    "glucose_high": "Glucose (High)",
    "fbs_value": "Fasting Glucose",
    "ehba1c_value": "eHbA1c",
    "gss_day": "GSS Day",
    "gss_night": "GSS Night",
    "insulin_sensitivity": "Insulin Sensitivity",
    "insulin_production": "Insulin Production"
}

# Allowed metric column names for SQL injection prevention
# Based on actual daily_metrics table structure
ALLOWED_METRICS = {
    "carbs_total_g",
    "distance_total_m",
    "energy_expended_active_kcal",
    "energy_expended_basal_kcal",
    "energy_expended_total_kcal",
    "energy_intake_total_kcal",
    "fat_total_g",
    "fiber_total_g",
    "meal_count",
    "protein_total_g",
    "sat_fat_total_g",
    "steps_total",
    "stress_index",
    "sugar_total_g",
    "unsat_fat_total_g",
    "activity_score",
    "calories_spent",
    "hrv",
    "rhr",
    "heart_rate_latest",
    "hrr",
    "heart_rate_max",
    "heart_rate_min",
    "sleep_total_minutes",
    "sleep_deep_minutes",
    "sleep_light_minutes",
    "sleep_rem_minutes",
    "sleep_score",
    "systolic_bp",
    "diastolic_bp",
    "spo2",
    "temperature",
    "ehba1c_value",
    "glucose_value",
    "fbs_value",
    "glucose_high",
    "glucose_low",
    "insulin_sensitivity",
    "insulin_production",
    "gss_day",
    "gss_night",
    "pai_score",
    "days_to_reversal",
    "cgm_days_left",
    "photo_pending_count",
    "energy",  # Special case: complex energy metric
}
