"""
Configuration module for external API integration.
All values sourced from settings (credentials/<env>/.env).
"""
from ..settings import settings
from ..constants import API_PREFIX, API_VERSION, api_path

# ===========================================
# API ENDPOINTS
# ===========================================

API_PORT_8000_BASE = settings.API_PORT_8000_BASE
API_PORT_9001_BASE = settings.API_PORT_9001_BASE

# ===========================================
# FEATURE FLAGS
# ===========================================

USE_REAL_APIS = settings.USE_REAL_APIS

# ===========================================
# DEFAULT DEMOGRAPHICS
# ===========================================

DEFAULT_GENDER = "male"

DEFAULT_HEIGHT_CM_MALE = 170
DEFAULT_HEIGHT_CM_FEMALE = 157

DEFAULT_WEIGHT_KG_MALE = 75
DEFAULT_WEIGHT_KG_FEMALE = 65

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

MEDICATION_TIME_BREAKFAST = "08:00"
MEDICATION_TIME_LUNCH = "13:00"
MEDICATION_TIME_POST_LUNCH = "14:00"
MEDICATION_TIME_DINNER = "20:00"

# ===========================================
# API CONFIGURATION
# ===========================================

REQUEST_TIMEOUT = 40
MAX_RETRIES = 3

# ===========================================
# LAB FIELD MAPPING
# ===========================================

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
