"""
Profile Data Mapper
Transforms external Revival365 API responses to internal database schema
"""
from __future__ import annotations

from typing import Dict, Any, Optional
from datetime import datetime


def feet_to_cm(feet: float) -> float:
    """Convert height from feet to centimeters."""
    return feet * 30.48


def normalize_sex(sex: Optional[str]) -> Optional[str]:
    """
    Normalize sex value to match database constraints.
    Database accepts: 'male', 'female', 'other', 'unknown'
    """
    if not sex:
        return "unknown"

    sex_lower = sex.lower()
    if sex_lower in ("male", "m"):
        return "male"
    elif sex_lower in ("female", "f"):
        return "female"
    else:
        return "other"


def parse_appointment_datetime(dt_str: Optional[str]) -> Optional[datetime]:
    """
    Parse appointment datetime string to datetime object.
    Handles format: "2025-02-19 22:00"
    """
    if not dt_str:
        return None

    try:
        # Try parsing with the format from API
        return datetime.strptime(dt_str, "%Y-%m-%d %H:%M")
    except (ValueError, TypeError):
        return None


def map_profile_to_db(api_profile: Dict[str, Any]) -> Dict[str, Any]:
    """
    Transform Revival365 API profile response to database schema.

    Args:
        api_profile: Profile data from Revival365 API

    Returns:
        Dictionary with keys matching user_profiles table columns.
        All fields are included with None as default for missing values.
    """
    # Build display name from first and last name
    first_name = api_profile.get("firstName", "")
    last_name = api_profile.get("lastName", "")
    display_name = f"{first_name} {last_name}".strip() or None

    # Convert height from feet to cm
    height_feet = api_profile.get("height")
    height_cm = feet_to_cm(height_feet) if height_feet else None

    # Parse appointment datetime
    appointment_dt = parse_appointment_datetime(api_profile.get("appointmentDateTime"))

    # Parse dates
    plan_expiry = api_profile.get("planExpiryDate")
    delivery_date = api_profile.get("deliveryDate")

    return {
        # Core fields (existing in schema)
        "display_name": display_name,
        "email": api_profile.get("email"),
        "phone": api_profile.get("mobileNumber"),
        "tz": None,  # Not provided by API, can be set manually later
        "locale": None,  # Not provided by API, can be set manually later
        "dob": api_profile.get("dob"),  # Already in YYYY-MM-DD format
        "sex": normalize_sex(api_profile.get("sex")),
        "height_cm": height_cm,
        "weight_kg": api_profile.get("weight"),
        "avatar_url": api_profile.get("profileUrl"),

        # Personal information (new fields)
        "first_name": first_name or None,
        "last_name": last_name or None,
        "address": api_profile.get("address"),
        "state": api_profile.get("state"),
        "city": api_profile.get("city"),
        "zipcode": api_profile.get("zipcode"),
        "country": api_profile.get("country"),
        "age": api_profile.get("age"),

        # Health information
        "is_diabetic": api_profile.get("isDiabetic"),
        "diabetic_duration": api_profile.get("diabeticDuration"),
        "is_on_insulin": api_profile.get("isOnInsulin"),
        "is_on_medication": api_profile.get("isOnMedication"),
        "hba1c_value": api_profile.get("hba1cValue"),

        # Body composition
        "body_fat_percentage": api_profile.get("bodyFatPercentage"),
        "cutaneous_fat": api_profile.get("cutaneousFat"),
        "visceral_fat": api_profile.get("visceralFat"),

        # Communication preferences
        "preferred_languages": api_profile.get("preferedLanguages"),  # Note: API has typo "prefered"
        "push_token": api_profile.get("pushToken"),
        "doctor_code": api_profile.get("doctorCode"),
        "call_token": api_profile.get("callToken"),  # Optional - may or may not be in API response

        # Status fields
        "order_status": api_profile.get("orderStatus"),
        "appointment_status": api_profile.get("appointmentStatus"),
        "report_status": api_profile.get("reportStatus"),
        "sample_collection_status": api_profile.get("sampleCollectionStatus"),
        "schedule_status": api_profile.get("scheduleStatus"),
        "home_view_status": api_profile.get("homeViewStatus"),
        "chat_user_status": api_profile.get("chatUserStatus"),
        "webchat": api_profile.get("webchat"),
        "mobilechat": api_profile.get("mobilechat"),

        # Appointment and plan
        "appointment_datetime": appointment_dt,
        "plan_name": api_profile.get("planName"),
        "plan_expiry_date": plan_expiry if plan_expiry else None,
        "delivery_status": api_profile.get("deliveryStatus"),
        "delivery_date": delivery_date if delivery_date else None,
        "note": api_profile.get("note"),
    }
