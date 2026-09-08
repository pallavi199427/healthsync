"""
Data transformation functions for external API integration
Converts data from the API to protocol's expected format
"""

from typing import Dict, List, Optional, Tuple
from datetime import datetime
from .protocol_config import (
    LAB_FIELD_MAPPING,
    DEFAULT_GENDER,
    DEFAULT_HEIGHT_CM_MALE,
    DEFAULT_HEIGHT_CM_FEMALE,
    DEFAULT_WEIGHT_KG_MALE,
    DEFAULT_WEIGHT_KG_FEMALE,
    DEFAULT_LIFESTYLE,
    MEDICATION_TIME_BREAKFAST,
    MEDICATION_TIME_LUNCH,
    MEDICATION_TIME_POST_LUNCH,
    MEDICATION_TIME_DINNER
)


def transform_patient_list_from_api(patients_raw: List[Dict]) -> List[Dict]:
    """
    Transform patient list from API format to protocol format

    API format:
    {
      "id": 132,
      "name": "Rayudu Dhananjaya",
      "age": 54,
      "dateOfBirth": "1970-10-12T00:00:00.000Z",
      "isDiabetic": 1
    }

    Protocol format:
    {
      "patient_id": "132",
      "name": "Rayudu Dhananjaya",
      "age": 54,
      "has_protocol": false,
      "last_visit": "2025-12-12"
    }
    """
    transformed = []
    current_date = datetime.now().strftime("%Y-%m-%d")

    for patient in patients_raw:
        transformed.append({
            "patient_id": str(patient.get("id", "")),
            "name": patient.get("name", "Unknown"),
            "age": patient.get("age", 0) or 0,
            "has_protocol": False,  # Will be updated by caller
            "last_visit": current_date
        })

    return transformed


def extract_lab_reports_from_api(report_data: Dict) -> Dict:
    """
    Extract lab reports from API nested structure

    Extracts values from analysis.rawData and maps to protocol field names
    """
    raw_data = report_data.get('analysis', {}).get('rawData', {})
    lab_reports = {}

    for api_field, protocol_field in LAB_FIELD_MAPPING.items():
        if api_field in raw_data:
            value = raw_data[api_field].get('value')
            if value is not None:
                lab_reports[protocol_field] = value

    return lab_reports


def convert_frequency_to_times(frequency_str: str) -> Tuple[str, List[str]]:
    """
    Convert medication frequency from "B-L-D" format to times array

    Pattern: "{breakfast_count}-{lunch_count}-{dinner_count}"

    Examples:
      "1-0-1" → ("twice_daily", ["08:00", "20:00"])
      "0-0-1" → ("once_daily", ["20:00"])
      "1-1-1" → ("thrice_daily", ["08:00", "13:00", "20:00"])
      "1-2-1" → ("custom", ["08:00", "13:00", "14:00", "20:00"])
      "0-0-0" → ("as_needed", [])

    Returns:
        Tuple of (frequency_label, times_array)
    """
    # Handle special cases
    if not frequency_str or frequency_str.strip() == "":
        return ("as_needed", [])

    frequency_lower = frequency_str.lower().strip()
    if "week" in frequency_lower:
        return ("weekly", [MEDICATION_TIME_BREAKFAST])
    if "month" in frequency_lower:
        return ("monthly", [MEDICATION_TIME_BREAKFAST])

    # Parse B-L-D pattern
    parts = frequency_str.split("-")
    if len(parts) != 3:
        # If not in expected format, return as-is
        return ("custom", [MEDICATION_TIME_BREAKFAST])

    try:
        b_count = int(parts[0])
        l_count = int(parts[1])
        d_count = int(parts[2])
    except ValueError:
        return ("custom", [MEDICATION_TIME_BREAKFAST])

    total = b_count + l_count + d_count

    if total == 0:
        return ("as_needed", [])

    times = []

    # Add breakfast doses
    for _ in range(b_count):
        times.append(MEDICATION_TIME_BREAKFAST)

    # Add lunch doses
    for i in range(l_count):
        if i == 0:
            times.append(MEDICATION_TIME_LUNCH)
        else:
            times.append(MEDICATION_TIME_POST_LUNCH)

    # Add dinner doses
    for _ in range(d_count):
        times.append(MEDICATION_TIME_DINNER)

    # Determine frequency label
    frequency_labels = {
        1: "once_daily",
        2: "twice_daily",
        3: "thrice_daily"
    }
    frequency_label = frequency_labels.get(total, "custom")

    return (frequency_label, times)


def get_default_demographics(name: str, age: int) -> Dict:
    """
    Generate default demographics with age-adjusted values
    Always defaults to male as user can select in UI

    Args:
        name: Patient name
        age: Patient age

    Returns:
        Dictionary with age, gender, height_cm, weight_kg
    """
    # Always default to male
    gender = DEFAULT_GENDER

    # Age adjustment factor (older patients tend to weigh more)
    age_adjustment = max(0, (age - 40) * 0.3)

    if gender == "male":
        height = DEFAULT_HEIGHT_CM_MALE
        weight = DEFAULT_WEIGHT_KG_MALE + age_adjustment
    else:
        height = DEFAULT_HEIGHT_CM_FEMALE
        weight = DEFAULT_WEIGHT_KG_FEMALE + age_adjustment

    return {
        "age": age,
        "gender": gender,
        "height_cm": height,
        "weight_kg": round(weight, 1)
    }


def transform_medications_from_api(medications_data: Dict) -> List[Dict]:
    """
    Transform medications from API format to protocol format

    API format (nested in report):
    {
      "current_medications": [
        {
          "medicationName": "deplatt",
          "dosage": "75",
          "frequency": "0-0-1",
          "medicationType": "Medication"
        }
      ]
    }

    Protocol format:
    [
      {
        "name": "deplatt",
        "dose": "75",
        "frequency": "once_daily",
        "times": ["20:00"]
      }
    ]
    """
    transformed = []
    current_meds = medications_data.get('current_medications', [])

    for med in current_meds:
        # Convert frequency to times
        frequency_str = med.get('frequency', '')
        frequency_label, times = convert_frequency_to_times(frequency_str)

        transformed.append({
            "name": med.get('medicationName', 'Unknown'),
            "dose": med.get('dosage', ''),
            "frequency": frequency_label,
            "times": times
        })

    return transformed


def get_latest_body_metrics(body_metrics_array: List[Dict]) -> Optional[Dict]:
    """
    Get the latest body metrics from array sorted by date

    Args:
        body_metrics_array: Array of body metrics from port 8000

    Returns:
        Latest body metrics dict or None if array is empty
    """
    if not body_metrics_array or len(body_metrics_array) == 0:
        return None

    # Sort by date if 'date' or 'created_at' field exists
    sorted_metrics = sorted(
        body_metrics_array,
        key=lambda x: x.get('date') or x.get('created_at') or '',
        reverse=True
    )

    return sorted_metrics[0] if sorted_metrics else None


def merge_with_lifestyle_defaults(lifestyle_data: Dict) -> Dict:
    """
    Merge provided lifestyle data with defaults

    Args:
        lifestyle_data: Partial lifestyle data from APIs

    Returns:
        Complete lifestyle dict with defaults filled in
    """
    merged = DEFAULT_LIFESTYLE.copy()

    if lifestyle_data:
        merged.update(lifestyle_data)

    return merged
