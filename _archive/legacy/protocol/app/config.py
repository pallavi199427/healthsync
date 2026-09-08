"""
Configuration module for external API integration
Centralizes all API URLs, defaults, and feature flags
"""

import os

# ===========================================
# API ENDPOINTS
# ===========================================

# Port 8000 - FastAPI Backend (Primary data source)
API_PORT_8000_BASE = os.getenv("API_PORT_8000_BASE", "https://v2api.revival365ai.com:8000")
API_VERSION = os.getenv("API_VERSION", "v1").strip("/")
API_PREFIX = f"/{API_VERSION}"


def api_path(path: str = "") -> str:
    """Build a versioned API path from a resource path."""
    if not path:
        return API_PREFIX
    return f"{API_PREFIX}/{path.lstrip('/')}"

# Port 9001 - Mock API (Fallback for testing)
API_PORT_9001_BASE = os.getenv("API_PORT_9001_BASE", "https://v2api.revival365ai.com:9001")

# ===========================================
# FEATURE FLAGS
# ===========================================

# Use real APIs (True) or mock API (False)
USE_REAL_APIS = os.getenv("USE_REAL_APIS", "true").lower() == "true"

# ===========================================
# DEFAULT DEMOGRAPHICS
# ===========================================

# Always default to male as user can select in UI
DEFAULT_GENDER = "male"

# Height defaults (in cm)
DEFAULT_HEIGHT_CM_MALE = int(os.getenv("DEFAULT_HEIGHT_CM_MALE", "170"))
DEFAULT_HEIGHT_CM_FEMALE = int(os.getenv("DEFAULT_HEIGHT_CM_FEMALE", "157"))

# Weight defaults (in kg)
DEFAULT_WEIGHT_KG_MALE = int(os.getenv("DEFAULT_WEIGHT_KG_MALE", "75"))
DEFAULT_WEIGHT_KG_FEMALE = int(os.getenv("DEFAULT_WEIGHT_KG_FEMALE", "65"))

# ===========================================
# LIFESTYLE DEFAULTS
# ===========================================

DEFAULT_LIFESTYLE = {
    "wake_time": "06:00",
    "sleep_time": "22:30",
    "work_start": "09:00",
    "work_end": "18:00",
    "cultural_food_preference": "indian_vegetarian",
    "activity_level": "sedentary"
}

# ===========================================
# MEDICATION TIME MAPPING
# ===========================================

# Standard medication times for frequency conversion
MEDICATION_TIME_BREAKFAST = "08:00"
MEDICATION_TIME_LUNCH = "13:00"
MEDICATION_TIME_POST_LUNCH = "14:00"
MEDICATION_TIME_DINNER = "20:00"

# ===========================================
# API CONFIGURATION
# ===========================================

# Request timeout in seconds
REQUEST_TIMEOUT = 40

# Maximum retry attempts for failed requests
MAX_RETRIES = 3

# ===========================================
# LAB FIELD MAPPING
# ===========================================

# Maps API lab field names to protocol field names
LAB_FIELD_MAPPING = {
    "HbA1c": "hba1c_pct",
    "FASTING BLOOD SUGAR(GLUCOSE)": "fbg_mgdl",
    "TRIGLYCERIDES": "triglycerides_mgdl",
    "HDL CHOLESTEROL - DIRECT": "hdl_mgdl",
    "LDL CHOLESTEROL - DIRECT": "ldl_mgdl",
    "EST. GLOMERULAR FILTRATION RATE (eGFR)": "egfr",
    "CREATININE - SERUM": "creatinine_mgdl",
    "VITAMIN B-12": "vitamin_b12_pgml",
    "25-OH VITAMIN D (TOTAL)": "vitamin_d_ngml"
}
