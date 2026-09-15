"""
Self-service / staff data export — DPDP Right to Access.

Bundles a patient's data across the app into one JSON response: profile, questionnaire
responses, medications (+ history), lifestyle info, body metrics, notes, protocol,
payments/plans/kit-orders/blood-tests, meal/nutrition logs, and recent health time-series
readings. Available to staff (viewing any patient) and to the patient themselves once a
patient-facing client exists, via the same self-or-staff pattern used by bootstrap.py.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends
from psycopg import AsyncConnection

from ..cognito_auth import Actor, format_actor
from ..constants import api_path
from ..db import get_db
from ..repositories import (
    UserRepository,
    QuestionnaireRepository,
    LifestyleInfoRepository,
    BodyMetricsRepository,
    HealthRepository,
    NutritionRepository,
    DashboardRepository,
    PaymentRepository,
)
from .deps import require_patient_access

router = APIRouter(prefix=api_path("users"), tags=["data-export"])
logger = logging.getLogger(__name__)

# Health time-series readings included in the export. Capped to the last 365 days per
# metric by default — DPDP's Right to Access implies the complete record, but an
# unbounded export of years of raw CGM points (readings every few minutes) would be
# impractically large for a JSON response; 365 days balances completeness against size.
# Document this cap explicitly in the response itself rather than silently truncating.
_EXPORT_LOOKBACK_DAYS = 365
_HEALTH_METRICS = ["glucose", "heart_rate", "hrv", "steps", "sleep"]


@router.get("/{user_id}/data-export")
async def export_user_data(
    user_id: str,
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(require_patient_access),
):
    user_repo = UserRepository(conn)
    questionnaire_repo = QuestionnaireRepository(conn)
    lifestyle_repo = LifestyleInfoRepository(conn)
    body_metrics_repo = BodyMetricsRepository(conn)
    health_repo = HealthRepository(conn)
    nutrition_repo = NutritionRepository(conn)
    dashboard_repo = DashboardRepository(conn)
    payment_repo = PaymentRepository(conn)

    numeric_id: Optional[int]
    try:
        numeric_id = int(user_id)
    except ValueError:
        numeric_id = None

    profile = await user_repo.get_user_profile(user_id)

    questionnaire_responses = []
    medications = []
    medication_history = []
    if numeric_id is not None:
        try:
            questionnaire_responses = await questionnaire_repo.get_questionnaire_responses(numeric_id)
        except Exception:
            logger.exception("Data export: failed to fetch questionnaire responses (user_id=%s)", user_id)
            questionnaire_responses = []
        try:
            medications_result = await questionnaire_repo.get_medications(numeric_id)
            medications = medications_result if isinstance(medications_result, list) else medications_result.get("medications", [])
        except Exception:
            logger.exception("Data export: failed to fetch medications (user_id=%s)", user_id)
            medications = []
        try:
            medication_history = await questionnaire_repo.get_medication_history(user_id=numeric_id, medication_id=None)
        except Exception:
            logger.exception("Data export: failed to fetch medication history (user_id=%s)", user_id)
            medication_history = []

    lifestyle_info = None
    try:
        lifestyle_info = await lifestyle_repo.get_lifestyle_info(numeric_id) if numeric_id is not None else None
    except Exception:
        logger.exception("Data export: failed to fetch lifestyle info (user_id=%s)", user_id)
        lifestyle_info = None

    body_metrics = []
    try:
        body_metrics = await body_metrics_repo.get_body_metrics(numeric_id, limit=10000) if numeric_id is not None else []
    except Exception:
        logger.exception("Data export: failed to fetch body metrics (user_id=%s)", user_id)
        body_metrics = []

    notes = []
    try:
        notes = await dashboard_repo.get_notes(numeric_id, include_deleted=True) if numeric_id is not None else []
    except Exception:
        logger.exception("Data export: failed to fetch notes (user_id=%s)", user_id)
        notes = []

    protocol = None
    try:
        protocol = await dashboard_repo.get_protocol(numeric_id) if numeric_id is not None else None
    except Exception:
        logger.exception("Data export: failed to fetch protocol (user_id=%s)", user_id)
        protocol = None

    payments, kit_orders, blood_tests = [], [], []
    if numeric_id is not None:
        try:
            payments = await payment_repo.list_payments_for_user(numeric_id)
        except Exception:
            logger.exception("Data export: failed to fetch payments (user_id=%s)", user_id)
            payments = []
        try:
            kit_orders = await payment_repo.list_kit_orders_for_user(numeric_id)
        except Exception:
            logger.exception("Data export: failed to fetch kit orders (user_id=%s)", user_id)
            kit_orders = []
        try:
            blood_tests = await payment_repo.list_blood_tests_for_user(numeric_id)
        except Exception:
            logger.exception("Data export: failed to fetch blood tests (user_id=%s)", user_id)
            blood_tests = []

    meals = []
    try:
        meals = await nutrition_repo.get_meal_nutrients(user_id, limit=10000)
    except Exception:
        logger.exception("Data export: failed to fetch meals (user_id=%s)", user_id)
        meals = []

    end_date = datetime.now(timezone.utc).date().isoformat()
    start_date = (datetime.now(timezone.utc).date().replace(
        year=datetime.now(timezone.utc).year - 1
    )).isoformat()

    health_readings: dict[str, object] = {}
    for metric in _HEALTH_METRICS:
        try:
            method = getattr(health_repo, f"get_{metric}_readings")
            health_readings[metric] = await method(
                user_id=user_id, start_date=start_date, end_date=end_date, limit=None,
            )
        except Exception:
            logger.exception("Data export: failed to fetch %s readings (user_id=%s)", metric, user_id)
            health_readings[metric] = {"error": "unavailable"}

    return {
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "exportedBy": format_actor(actor),
        "user_id": user_id,
        "profile": profile,
        "questionnaireResponses": questionnaire_responses,
        "medications": medications,
        "medicationHistory": medication_history,
        "lifestyleInfo": lifestyle_info,
        "bodyMetrics": body_metrics,
        "notes": notes,
        "protocol": protocol,
        "payments": payments,
        "kitOrders": kit_orders,
        "bloodTests": blood_tests,
        "meals": meals,
        "healthReadings": {
            "note": f"Limited to the last {_EXPORT_LOOKBACK_DAYS} days per metric.",
            "dateRange": {"start": start_date, "end": end_date},
            "metrics": health_readings,
        },
    }
