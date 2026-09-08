from __future__ import annotations

from datetime import date, datetime
from typing import Any, Optional

from .config import CONFIG

_NEGATIVE_QUESTIONNAIRE_ANSWERS = {"", "no", "none of the above"}


def _serialize_date(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def adapt_user_profile(profile_payload: Optional[dict[str, Any]], user_id: int) -> Optional[dict[str, Any]]:
    if not profile_payload:
        return None

    return {
        "content": {
            "id": str(profile_payload.get("user_id") or user_id),
            "displayName": profile_payload.get("display_name"),
            "email": profile_payload.get("email"),
            "phone": profile_payload.get("phone"),
            "dob": _serialize_date(profile_payload.get("dob")),
            "sex": profile_payload.get("sex"),
            "height": profile_payload.get("height_cm"),
            "weight": profile_payload.get("weight_kg"),
            "age": profile_payload.get("age"),
            "isDiabetic": profile_payload.get("is_diabetic"),
            "diabeticDuration": profile_payload.get("diabetic_duration"),
            "isOnInsulin": profile_payload.get("is_on_insulin"),
            "isOnMedication": profile_payload.get("is_on_medication"),
            "hba1cValue": profile_payload.get("hba1c_value"),
            "clinicalPhenotype": profile_payload.get("clinical_phenotype"),
            "targetThresholds": profile_payload.get("target_thresholds"),
        }
    }


def adapt_medications(payload: Optional[dict[str, Any]]) -> list[dict[str, Any]]:
    if not payload:
        return []

    result = []
    for med in payload.get("medications") or []:
        if med.get("is_paused"):
            continue
        result.append(
            {
                "medicationName": med.get("medication_name"),
                "medicationType": med.get("medication_type"),
                "dosage": med.get("dosage"),
                "frequency": med.get("frequency"),
                "startDate": _serialize_date(med.get("start_date")),
                "endDate": _serialize_date(med.get("end_date")),
            }
        )
    return result


def _normalize_answer(answer: Any) -> str:
    return " ".join(str(answer or "").strip().lower().split())


def _answer_matches(answer: Any, symptom: str) -> bool:
    normalized_answer = _normalize_answer(answer)
    if normalized_answer in _NEGATIVE_QUESTIONNAIRE_ANSWERS:
        return False
    normalized_symptom = _normalize_answer(symptom)
    return bool(normalized_symptom) and normalized_symptom in normalized_answer


def adapt_questionnaire_responses(payload: Optional[dict[str, Any]]) -> dict[str, list[bool]]:
    responses = (payload or {}).get("responses") or []
    adapted: dict[str, list[bool]] = {}

    for complication, q_config in CONFIG["complication_questionnaires"].items():
        adapted[complication] = [
            any(_answer_matches(row.get("answer"), symptom) for row in responses)
            for symptom in q_config.get("questions", [])
        ]

    return adapted
