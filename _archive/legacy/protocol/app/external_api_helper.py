"""
External API Helper
Makes HTTP requests to the FastAPI backend for patient data
"""

import json
import requests
from typing import Dict, List, Optional
import os
import sys
from app.engines.macro_calculator import calculate_tdee, calculate_bmr
import urllib3

# Disable SSL warnings for local development
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)


# Add parent directory to path for imports
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.utils.body_fat_calculator import get_body_fat_with_fallback, validate_body_measurements

# ===========================================
# API CONFIGURATION
# ===========================================

# Import configuration
from app.config import (
    API_PORT_8000_BASE,
    USE_REAL_APIS,
    REQUEST_TIMEOUT,
    api_path,
)

# External API server configuration - use port 8000 (FastAPI backend)
API_BASE_URL = os.getenv("EXTERNAL_API_URL", API_PORT_8000_BASE)
API_KEY = os.getenv("EXTERNAL_API_KEY", "")  # Add authentication token when available

# ===========================================
# RAW API CALL FUNCTIONS (REAL APIS)
# ===========================================

def fetch_from_api_patients():
    """Fetch patient list from FastAPI backend (port 8000)"""
    url = f"{API_PORT_8000_BASE}/api/patients"
    print(f"[API] Calling port 8000: {url}")
    response = requests.get(url, timeout=REQUEST_TIMEOUT, verify=False)
    response.raise_for_status()
    return response.json()


def fetch_from_api_report(patient_id: str):
    """Fetch patient report from FastAPI backend (port 8000)"""
    url = f"{API_PORT_8000_BASE}/api/report/{patient_id}"
    print(f"[API] Calling port 8000: {url}")
    response = requests.get(url, timeout=REQUEST_TIMEOUT, verify=False)
    response.raise_for_status()
    return response.json()


def fetch_from_port_8000_body_metrics(user_id: str):
    """Fetch body metrics from port 8000 (FastAPI backend)"""
    url = f"{API_PORT_8000_BASE}{api_path(f'body-metrics/{user_id}')}"
    print(f"[API] Calling port 8000: {url}")
    try:
        response = requests.get(url, timeout=REQUEST_TIMEOUT, verify=False)
        response.raise_for_status()
        return response.json()
    except Exception as e:
        print(f"[API] Port 8000 body metrics not available: {e}")
        return []  # Returns empty currently


def fetch_from_port_8000_questionnaire(user_id: str):
    """Fetch questionnaire from port 8000 (FastAPI backend)"""
    url = f"{API_PORT_8000_BASE}{api_path(f'questionnaire/{user_id}')}"
    print(f"[API] Calling port 8000: {url}")
    try:
        response = requests.get(url, timeout=REQUEST_TIMEOUT, verify=False)
        response.raise_for_status()
        return response.json()
    except Exception as e:
        print(f"[API] Port 8000 questionnaire not available: {e}")
        return {"responses": []}  # Returns empty currently


# ===========================================
# API HELPER METHODS
# ===========================================

def fetch_patient_list() -> List[Dict]:
    """
    Fetch list of patients from external API
    Uses PORT 8000 (FastAPI) as the primary API

    Returns:
        List of patient dictionaries with patient_id, name, age, has_protocol, last_visit
    """
    try:
        if USE_REAL_APIS:
            print(f"[API] Fetching patient list from PORT 8000 (FastAPI)")
            # Call FastAPI backend
            patients_raw = fetch_from_api_patients()

            # Transform to protocol format
            from app.transformers import transform_patient_list_from_api
            patients = transform_patient_list_from_api(patients_raw)

            # Check protocol status for each patient
            # (Note: has_protocol will be checked when loading patient details)

            print(f"[API] Successfully fetched {len(patients)} patients from port 8000")
            return patients
        else:
            # Fallback to mock API (port 9001)
            print(f"[API] Fetching patient list from MOCK API (port 9001)")

            headers = {}
            if API_KEY:
                headers["Authorization"] = f"Bearer {API_KEY}"

            response = requests.get(
                f"{API_BASE_URL}/api/patients",
                headers=headers,
                timeout=REQUEST_TIMEOUT,
                verify=False
            )
            response.raise_for_status()

            data = response.json()
            if data.get("success"):
                print(f"[API] Successfully fetched {len(data['patients'])} patients from mock API")
                return data["patients"]
            else:
                print(f"[API] Error in response: {data.get('error', 'Unknown error')}")
                return []

    except requests.exceptions.ConnectionError:
        print(f"[API ERROR] Cannot connect to external API server")
        print("[API ERROR] Make sure the external API server is running")
        return []
    except requests.exceptions.Timeout:
        print(f"[API ERROR] Request timeout after {REQUEST_TIMEOUT} seconds")
        return []
    except Exception as e:
        print(f"[API ERROR] Failed to fetch patient list: {str(e)}")
        import traceback
        traceback.print_exc()
        return []


def fetch_patient_reports(patient_id: str) -> Optional[Dict]:
    """
    Fetch patient medical reports from external API
    Aggregates from PORT 8000 (FastAPI backend)

    Args:
        patient_id: Patient identifier

    Returns:
        Dictionary containing patient demographics, lab reports, lifestyle, medications, contraindications
    """
    try:
        if USE_REAL_APIS:
            print(f"[API] Fetching reports for patient {patient_id} from PORT 8000 (FastAPI)")

            # PRIMARY SOURCE: FastAPI backend
            report_data = fetch_from_api_report(patient_id)

            # Import transformers
            from app.transformers import (
                extract_lab_reports_from_api,
                get_default_demographics,
                transform_medications_from_api,
                get_latest_body_metrics,
                merge_with_lifestyle_defaults
            )

            # Get patient info from list (for name/age)
            patients = fetch_patient_list()
            patient_info = next((p for p in patients if p['patient_id'] == patient_id), None)

            if not patient_info:
                print(f"[API ERROR] Patient {patient_id} not found in patient list")
                return None

            # Check if report exists (API returns status 201 when no report available)
            if not report_data or 'analysis' not in report_data:
                if report_data and report_data.get('status') == 201:
                    print(f"[API INFO] Patient {patient_id} has no health reports yet - returning empty data for manual entry")
                else:
                    print(f"[API INFO] No report data from FastAPI for {patient_id} - returning empty data for manual entry")

                # Return minimal patient data for manual entry
                demographics = get_default_demographics(patient_info['name'], patient_info['age'])

                return {
                    "patient_id": patient_id,
                    "name": patient_info['name'],
                    "demographics": demographics,
                    "lab_reports": {},
                    "lifestyle": merge_with_lifestyle_defaults({}),
                    "current_medications": [],
                    "current_supplements": [],
                    "contraindications": []
                }

            # Extract lab reports
            lab_reports = extract_lab_reports_from_api(report_data)

            # Generate demographics with defaults (always male as user can select)
            demographics = get_default_demographics(
                patient_info['name'],
                patient_info['age']
            )

            # SUPPLEMENTAL SOURCE: Body metrics & questionnaire (currently returns empty)
            body_metrics = fetch_from_port_8000_body_metrics(patient_id)
            questionnaire = fetch_from_port_8000_questionnaire(patient_id)

            # Body measurements - get latest if available, otherwise leave empty
            body_measurements = {
                "waist_cm": None,
                "neck_cm": None,
                "hip_cm": None
            }

            latest_metrics = get_latest_body_metrics(body_metrics)
            if latest_metrics:
                body_measurements["waist_cm"] = latest_metrics.get("waist_cm")
                body_measurements["neck_cm"] = latest_metrics.get("neck_cm")
                body_measurements["hip_cm"] = latest_metrics.get("hip_cm")
                print(f"[API] Found body metrics for {patient_id}")

            lab_reports['body_measurements'] = body_measurements

            # Transform medications from port 8000
            medications_data = report_data.get('analysis', {}).get('medications', {})
            current_medications_raw = medications_data.get('current_medications', [])

            transformed_meds = transform_medications_from_api(medications_data)

            # Separate medications and supplements based on type
            medications = []
            supplements = []

            for i, med in enumerate(transformed_meds):
                if i < len(current_medications_raw):
                    med_type = current_medications_raw[i].get('medicationType', 'Medication')
                    if med_type == 'Supplement':
                        supplements.append(med)
                    else:
                        medications.append(med)
                else:
                    medications.append(med)

            # Lifestyle defaults (port 8000 questionnaire currently empty)
            lifestyle = merge_with_lifestyle_defaults({})

            # Build unified response
            unified_report = {
                "patient_id": patient_id,
                "name": patient_info['name'],
                "demographics": demographics,
                "lab_reports": lab_reports,
                "lifestyle": lifestyle,
                "current_medications": medications,
                "current_supplements": supplements,
                "contraindications": []  # Not available in current APIs
            }

            print(f"[API] Successfully aggregated reports for {patient_id}")
            print(f"[API]   Demographics: height={demographics['height_cm']}cm (default), "
                  f"weight={demographics['weight_kg']}kg (default), gender={demographics['gender']}")
            print(f"[API]   Lab values: HbA1c={lab_reports.get('hba1c_pct')}, FBG={lab_reports.get('fbg_mgdl')}")
            print(f"[API]   Medications: {len(medications)}, Supplements: {len(supplements)}")

            return unified_report

        else:
            # Fallback to mock API (port 9001)
            print(f"[API] Fetching reports for patient {patient_id} from MOCK API (port 9001)")

            headers = {}
            if API_KEY:
                headers["Authorization"] = f"Bearer {API_KEY}"

            response = requests.get(
                f"{API_BASE_URL}/api/patient/{patient_id}/reports",
                headers=headers,
                timeout=REQUEST_TIMEOUT,
                verify=False
            )
            response.raise_for_status()

            data = response.json()
            if data.get("success"):
                print(f"[API] Successfully fetched reports from mock API for patient: {patient_id}")
                return data["reports"]
            else:
                print(f"[API] Error fetching reports: {data.get('error', 'Unknown error')}")
                return None

    except requests.exceptions.ConnectionError:
        print(f"[API ERROR] Cannot connect to external API server")
        return None
    except requests.exceptions.Timeout:
        print(f"[API ERROR] Request timeout after {REQUEST_TIMEOUT} seconds")
        return None
    except Exception as e:
        print(f"[API ERROR] Failed to fetch patient reports: {str(e)}")
        import traceback
        traceback.print_exc()
        return None


def check_existing_protocol(patient_id: str) -> Dict:
    """
    Check if protocol exists for patient via external API

    Args:
        patient_id: Patient identifier

    Returns:
        Dictionary with 'exists' boolean and optional 'protocol', 'weekly_targets' data
    """
    try:
        print(f"[API] Checking for existing protocol: {patient_id}")

        headers = {}
        if API_KEY:
            headers["Authorization"] = f"Bearer {API_KEY}"

        response = requests.get(
            f"{API_BASE_URL}/api/patient/{patient_id}/protocol",
            headers=headers,
            timeout=REQUEST_TIMEOUT,
            verify=False
        )
        response.raise_for_status()

        data = response.json()
        if data.get("success"):
            if data.get("exists"):
                print(f"[API] Found existing protocol for patient: {patient_id}")
                return {
                    "exists": True,
                    "protocol": data.get("protocol"),
                    "weekly_targets": data.get("weekly_targets"),
                    "timestamp": data.get("timestamp")
                }
            else:
                print(f"[API] No existing protocol found for: {patient_id}")
                return {"exists": False}
        else:
            print(f"[API] Error checking protocol: {data.get('error', 'Unknown error')}")
            return {"exists": False}

    except requests.exceptions.ConnectionError:
        print(f"[API ERROR] Cannot connect to external API server at {API_BASE_URL}")
        return {"exists": False}
    except requests.exceptions.Timeout:
        print(f"[API ERROR] Request timeout after {REQUEST_TIMEOUT} seconds")
        return {"exists": False}
    except Exception as e:
        print(f"[API ERROR] Failed to check existing protocol: {str(e)}")
        return {"exists": False}


def post_protocol_to_external_api(patient_id: str, protocol_data: Dict) -> bool:
    """
    Post generated protocol to external API

    Args:
        patient_id: Patient identifier
        protocol_data: Complete protocol JSON

    Returns:
        True if successful, False otherwise
    """
    try:
        print(f"[API] Posting protocol to external API for patient: {patient_id}")

        headers = {"Content-Type": "application/json"}
        if API_KEY:
            headers["Authorization"] = f"Bearer {API_KEY}"

        response = requests.post(
            f"{API_BASE_URL}/api/patient/{patient_id}/protocol",
            json={"protocol": protocol_data},
            headers=headers,
            timeout=REQUEST_TIMEOUT,
            verify=False
        )
        response.raise_for_status()

        data = response.json()
        if data.get("success"):
            print(f"[API] Successfully posted protocol for patient: {patient_id}")
            return True
        else:
            print(f"[API] Error posting protocol: {data.get('error', 'Unknown error')}")
            return False

    except requests.exceptions.ConnectionError:
        print(f"[API ERROR] Cannot connect to external API server at {API_BASE_URL}")
        return False
    except requests.exceptions.Timeout:
        print(f"[API ERROR] Request timeout after {REQUEST_TIMEOUT} seconds")
        return False
    except Exception as e:
        print(f"[API ERROR] Failed to post protocol: {str(e)}")
        return False


def post_weekly_targets_to_external_api(patient_id: str, weekly_targets: Dict) -> bool:
    """
    Post weekly targets to external API

    Args:
        patient_id: Patient identifier
        weekly_targets: Weekly targets JSON

    Returns:
        True if successful, False otherwise
    """
    try:
        print(f"[API] Posting weekly targets to external API for patient: {patient_id}")

        headers = {"Content-Type": "application/json"}
        if API_KEY:
            headers["Authorization"] = f"Bearer {API_KEY}"

        response = requests.post(
            f"{API_BASE_URL}/api/patient/{patient_id}/weekly-targets",
            json={"weekly_targets": weekly_targets},
            headers=headers,
            timeout=REQUEST_TIMEOUT,
            verify=False
        )
        response.raise_for_status()

        data = response.json()
        if data.get("success"):
            print(f"[API] Successfully posted weekly targets for patient: {patient_id}")
            return True
        else:
            print(f"[API] Error posting weekly targets: {data.get('error', 'Unknown error')}")
            return False

    except requests.exceptions.ConnectionError:
        print(f"[API ERROR] Cannot connect to external API server at {API_BASE_URL}")
        return False
    except requests.exceptions.Timeout:
        print(f"[API ERROR] Request timeout after {REQUEST_TIMEOUT} seconds")
        return False
    except Exception as e:
        print(f"[API ERROR] Failed to post weekly targets: {str(e)}")
        return False


# ===========================================
# DATA TRANSFORMATION HELPERS
# ===========================================

def transform_reports_to_baseline(reports: Dict) -> Dict:
    """
    Transform external medical reports format to internal baseline format
    This acts as the mapping layer between external API and external format
    Calculates body fat using Navy method if not provided
    """

    if not reports:
        return None

    # Get body fat with fallback to Navy method calculation
    body_fat_result = get_body_fat_with_fallback(
        lab_reports=reports["lab_reports"],
        demographics=reports.get('demographics', {})
    )

    # Extract and build demographics dict first (to avoid reference issues)
    demographics = {
        "name": reports.get("name", ""),
        "age": reports["demographics"].get("age"),
        "gender": reports["demographics"].get("gender"),
        "height_cm": reports["demographics"].get("height_cm"),
        "weight_kg": reports["demographics"].get("weight_kg"),
        "patient_id": reports.get("patient_id")  # Add patient_id for CGM scoring
    }

    # Extract other profile sections
    metabolic_baseline = {
        "hba1c_pct": reports["lab_reports"].get("hba1c_pct"),
        "fbg_mgdl": reports["lab_reports"].get("fbg_mgdl"),
        "tg_mg_dl": reports["lab_reports"].get("triglycerides_mgdl"),
        "hdl_mg_dl": reports["lab_reports"].get("hdl_mgdl"),
        "ldl_mg_dl": reports["lab_reports"].get("ldl_mgdl"),
        "bodyfat_pct": body_fat_result["bodyfat_pct"],
        "bodyfat_method": body_fat_result["bodyfat_method"],
        "bodyfat_is_calculated": body_fat_result["is_calculated"],
        "body_measurements": body_fat_result["body_measurements"],
        "egfr": reports["lab_reports"].get("egfr"),
        "creatinine_mg_dl": reports["lab_reports"].get("creatinine_mgdl")
    }

    lab_results = {
        "vitamin_b12": reports["lab_reports"].get("vitamin_b12_pgml"),
        "vitamin_d": reports["lab_reports"].get("vitamin_d_ngml")
    }

    lifestyle_constraints = {
        "wake_time": reports["lifestyle"].get("wake_time"),
        "sleep_time": reports["lifestyle"].get("sleep_time"),
        "work_schedule": f"{reports['lifestyle'].get('work_start', '09:00')}-{reports['lifestyle'].get('work_end', '17:00')}",
        "cultural_food_preference": reports["lifestyle"].get("cultural_food_preference"),
        "activity_level": reports["lifestyle"].get("activity_level"),
        "physical_activities": reports.get("physical_activities", [])  # Assuming this key; default empty
    }

    medical_history = {
        "current_medications": reports.get("current_medications", []),
        "current_supplements": reports.get("current_supplements", []),
        "contraindications": reports.get("contraindications", [])
    }

    # Compute nutrition assessment values now that dependencies are extracted
    def calculate_bmi(weight_kg, height_cm):
        """Simple BMI calculator (weight_kg / (height_m)^2)."""
        if weight_kg is not None and height_cm is not None and height_cm > 0:
            height_m = height_cm / 100.0
            return round(weight_kg / (height_m ** 2), 2)
        return None

    activity_level = lifestyle_constraints["activity_level"] or "sedentary"  # Default to sedentary
    bmr_kcal = calculate_bmr(demographics) if all(k in demographics for k in ["weight_kg", "height_cm", "age", "gender"]) else None
    tdee_kcal = calculate_tdee(demographics, activity_level, physical_activities=lifestyle_constraints.get("physical_activities", [])) if bmr_kcal else None
    bmi = calculate_bmi(demographics.get("weight_kg"), demographics.get("height_cm"))

    nutrition_assessment = {
        "bmr_kcal": bmr_kcal,
        "activitylevel": activity_level,  # Note: Keeping key as-is; consider standardizing to "activity_level"
        "bmi": bmi,
        "tdeekcal": tdee_kcal,
        "physicalactivities": lifestyle_constraints["physical_activities"]  # Use extracted value
    }

    # Now build the full enhanced_baseline
    enhanced_baseline = {
        "patient_profile": {
            "demographics": demographics,
            "metabolic_baseline": metabolic_baseline,
            "lab_results": lab_results,
            "lifestyle_constraints": lifestyle_constraints,
            "medical_history": medical_history,
            "nutrition_assessment": nutrition_assessment
        }
    }

    return enhanced_baseline


def transform_baseline_to_form_data(enhanced_baseline: Dict) -> Dict:
    """
    Transform enhanced baseline to form data for UI population
    Includes body measurements and medication times
    """

    if not enhanced_baseline:
        return {}

    profile = enhanced_baseline["patient_profile"]
    metabolic = profile["metabolic_baseline"]

    # Extract work schedule
    work_schedule = profile["lifestyle_constraints"]["work_schedule"]
    work_start, work_end = work_schedule.split("-") if "-" in work_schedule else ("09:00", "17:00")

    form_data = {
        "demographics": profile["demographics"],
        "metabolic": {
            "hba1c_pct": metabolic.get("hba1c_pct"),
            "fbg_mgdl": metabolic.get("fbg_mgdl"),
            "tg_mg_dl": metabolic.get("tg_mg_dl"),
            "hdl_mg_dl": metabolic.get("hdl_mg_dl"),
            "ldl_mg_dl": metabolic.get("ldl_mg_dl"),
            "bodyfat_pct": metabolic.get("bodyfat_pct"),
            "bodyfat_method": metabolic.get("bodyfat_method"),
            "bodyfat_is_calculated": metabolic.get("bodyfat_is_calculated", False),
            "egfr": metabolic.get("egfr"),
            "creatinine_mg_dl": metabolic.get("creatinine_mg_dl")
        },
        "body_measurements": metabolic.get("body_measurements", {}),
        "lab_results": {
            "vitamin_b12": profile.get("lab_results", {}).get("vitamin_b12"),
            "vitamin_d": profile.get("lab_results", {}).get("vitamin_d")
        },
        "lifestyle": {
            "wake_time": profile["lifestyle_constraints"]["wake_time"],
            "sleep_time": profile["lifestyle_constraints"]["sleep_time"],
            "work_start": work_start,
            "work_end": work_end,
            "cultural_food_preference": profile["lifestyle_constraints"]["cultural_food_preference"],
            "activity_level": profile["lifestyle_constraints"]["activity_level"]
        },
        "medications": profile["medical_history"]["current_medications"],
        "supplements": profile["medical_history"].get("current_supplements", []),
        "contraindications": profile["medical_history"]["contraindications"]
    }

    return form_data
