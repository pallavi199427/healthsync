"""
Bootstrap API — assembles all initial patient data in one call.
Called by the mobile app on login: GET /api/v1/users/{user_id}/bootstrap
"""
from __future__ import annotations

import time
import logging

from fastapi import APIRouter, Depends
from psycopg import AsyncConnection

from ..cognito_auth import Actor
from ..constants import api_path
from ..db import get_db
from ..exceptions import AuthorizationError
from ..repositories import (
    QuestionnaireRepository,
    BodyMetricsRepository,
    UserRepository,
    JourneyRepository,
)
from .deps import get_actor

router = APIRouter(prefix=api_path("users"), tags=["bootstrap"])
logger = logging.getLogger(__name__)

# Action labels per milestone kind — kept here so bootstrap can set them
_ACTION_LABELS = {
    "plan_subscribed":   "View Plan",
    "welcome_call":      "Join Call",
    "medical_diagnostic": "Schedule Now",
    "logistics":         "Track Shipment",
    "pairing":           "Start Pairing",
    "assessment":        "Start Assessment",
    "consultation":      "Book Appointment",
    "protocol":          "View Protocol",
}

_MS_IDS = {
    "plan_subscribed": "ms1", "welcome_call": "ms2", "medical_diagnostic": "ms3",
    "logistics": "ms4", "pairing": "ms5", "assessment": "ms6",
    "consultation": "ms7", "protocol": "ms8",
}


@router.get("/{user_id}/bootstrap")
async def get_bootstrap(
    user_id: str,
    conn: AsyncConnection = Depends(get_db),
    actor: Actor = Depends(get_actor),
):
    if actor.kind == "patient" and actor.id != user_id:
        raise AuthorizationError("Cannot access another user's data")

    questionnaire_repo = QuestionnaireRepository(conn)
    body_metrics_repo = BodyMetricsRepository(conn)
    user_repo = UserRepository(conn)

    try:
        numeric_id = int(user_id)
    except ValueError:
        numeric_id = None

    # --- Journey — journey_milestones is the sole source of truth ---
    db_milestones = await JourneyRepository.get_user_journey(conn, numeric_id) if numeric_id else []

    # Active plan comes directly from user_plans (no lifecycle indirection)
    plan_row = await JourneyRepository.get_active_plan_meta(conn, numeric_id) if numeric_id else None

    plan_meta = None
    if plan_row:
        status_map = {"active": "active", "pending_payment": "pending"}
        plan_meta = {
            "planName": plan_row["name"],
            "renewalTs": int(plan_row["expires_at"].timestamp() * 1000) if plan_row.get("expires_at") else None,
            "includes": plan_row["features"] or [],
            "status": status_map.get(plan_row["status"], "expired"),
        }

    milestones = []
    current_ms_id = None

    for db_row in db_milestones:
        milestone_key = db_row.get("milestone_key")
        status = db_row.get("status", "LOCKED")

        if not current_ms_id and status != "COMPLETED":
            current_ms_id = milestone_key

        # Inject subscription meta from live plan data
        meta = db_row.get("meta") or {}
        if db_row.get("kind") == "subscription" and plan_meta:
            meta = {**meta, "subscription": plan_meta}

        milestones.append({
            "id": _MS_IDS.get(milestone_key, milestone_key),
            "milestone_key": milestone_key,
            "title": db_row.get("title", ""),
            "description": db_row.get("description", ""),
            "status": status,
            "kind": db_row.get("kind", ""),
            "phase": db_row.get("phase", "onboarding"),
            "order": db_row.get("sort_order", 0),
            "actionLabel": _ACTION_LABELS.get(milestone_key) if status == "ACTION_REQUIRED" else None,
            "sub_flow_id": None,
            "meta": meta or None,
        })

    # Upgrade LOCKED → ACTION_REQUIRED for the current step if DB is stale
    if current_ms_id:
        for ms in milestones:
            if ms["milestone_key"] == current_ms_id and ms["status"] == "LOCKED":
                ms["status"] = "ACTION_REQUIRED"
                ms["actionLabel"] = _ACTION_LABELS.get(current_ms_id)
                break

    if current_ms_id is None and milestones:
        current_ms_id = milestones[-1]["milestone_key"]

    journey = {
        "programName": "Revival360",
        "current_milestone_id": current_ms_id,
        "milestones": milestones,
    }

    # --- Questionnaire ---
    try:
        q_data = await questionnaire_repo.get_questionnaire_responses(int(user_id))
        q_status = "completed" if q_data else "pending"
        q_responses = q_data or []
    except Exception:
        q_status = "pending"
        q_responses = []

    # Group responses by topic for medicalHistory tab
    topics: dict = {}
    for r in q_responses:
        tid = r.get("topic_name", "General")
        if tid not in topics:
            topics[tid] = {"locked": False, "questions": [], "answers": {}}
        topics[tid]["questions"].append({
            "id": str(r.get("question_id", "")),
            "text": r.get("question", ""),
            "type": r.get("optional_type", "text"),
            "required": True,
            "options": r.get("optionals", "").split(",") if r.get("optionals") else None,
        })
        topics[tid]["answers"][str(r.get("question_id", ""))] = r.get("answer", "")

    questionnaire = {
        "id": f"q_{user_id}",
        "title": "Health Questionnaire",
        "status": q_status,
        "currentQuestionIndex": len(q_responses),
        "tabs": {
            "medicalHistory": {
                "locked": False,
                "questions": [q for t in topics.values() for q in t["questions"]],
                "answers": {k: v for t in topics.values() for k, v in t["answers"].items()},
            },
            "bodyMetrics": {"locked": False, "metrics": []},
        },
        "lastSavedAt": None,
    }

    # --- Body Metrics ---
    try:
        bm = await body_metrics_repo.get_latest_body_metric(int(user_id))
    except Exception:
        bm = None

    def make_metric(label, unit, value):
        return {
            "id": label.lower(),
            "label": label,
            "unit": unit,
            "currentValue": value,
            "previousValue": None,
            "previousDate": None,
            "editable": True,
        }

    body_metrics = {
        "weight": make_metric("Weight", "kg", bm.get("weight") if bm else None),
        "waist": make_metric("Waist", "cm", bm.get("waist_circumference") if bm else None),
    }

    # --- User Profile ---
    try:
        profile_row = await user_repo.get_user_profile(user_id)
    except Exception:
        profile_row = None

    profile = None
    if profile_row:
        profile = {
            "id": user_id,
            "fullName": profile_row.get("display_name") or f"User {user_id}",
            "phone": profile_row.get("phone") or "",
            "email": profile_row.get("email"),
            "dateOfBirth": profile_row.get("dob"),
            "gender": profile_row.get("sex"),
            "emergencyContact": None,
            "addresses": [],
            "primary_address_id": None,
        }

    # --- Subscription — real data from user_plans + plans ---
    # Fetch all active plans for upgrade comparison
    all_plans = []
    try:
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT id, name, price_inr, features FROM plans WHERE is_active = TRUE ORDER BY price_inr ASC"
            )
            all_plans = await cur.fetchall()
    except Exception:
        logger.warning("Failed to fetch plan catalog for user=%s", user_id)

    def _entitlements(features: list) -> dict:
        return {
            "cgmSensors": next((int(f.split("(x")[1].rstrip(")")) for f in features if "CGM" in f and "(x" in f), 0),
            "consultationsPerMonth": 1,
            "diagnosticTests": True,
            "deviceShipment": True,
            "premiumSupport": any("Priority" in str(f) for f in features),
        }

    # Hardcoded add-on catalog (no addons table yet — these are always available)
    ADDONS = [
        {"id": "cgm_extra", "name": "Extra CGM Sensor", "price": 1500, "icon": "📡", "category": "device", "available": True},
        {"id": "lab_test", "name": "Lab Test", "price": 999, "icon": "🧪", "category": "test", "available": True},
        {"id": "consult_extra", "name": "Extra Consultation", "price": 799, "icon": "👨‍⚕️", "category": "consultation", "available": True},
        {"id": "dietitian", "name": "Dietitian Session", "price": 599, "icon": "🥗", "category": "consultation", "available": True},
    ]

    if plan_meta and plan_row:
        current_price = float(plan_row["price_inr"])
        current_plan_id = plan_row["user_plan_id"]

        upgrades = []
        for p in all_plans:
            if float(p["price_inr"]) <= current_price:
                continue
            features = p["features"] or []
            upgrades.append({
                "id": str(p["id"]),
                "name": p["name"],
                "price": float(p["price_inr"]),
                "currency": "INR",
                "features": features,
                "highlighted": len(upgrades) == 0,
                "entitlements": _entitlements(features),
            })

        subscription = {
            "currentPlan": {
                "id": str(current_plan_id),
                "name": plan_meta["planName"],
                "price": current_price,
                "currency": "INR",
                "billingCycle": "monthly",
                "renewsAt": plan_row["expires_at"].isoformat() if plan_row["expires_at"] else "",
                "includes": plan_meta["includes"],
                "status": plan_meta["status"],
                "entitlements": _entitlements(plan_meta["includes"]),
            },
            "upgrades": upgrades,
            "addons": ADDONS,
        }
    else:
        subscription = {
            "currentPlan": {
                "id": "none", "name": "No Active Plan", "price": 0, "currency": "INR",
                "billingCycle": "monthly", "renewsAt": "", "includes": [], "status": "active",
                "entitlements": {
                    "cgmSensors": 0, "consultationsPerMonth": 0,
                    "diagnosticTests": False, "deviceShipment": False, "premiumSupport": False,
                },
            },
            "upgrades": [
                {
                    "id": str(p["id"]),
                    "name": p["name"],
                    "price": float(p["price_inr"]),
                    "currency": "INR",
                    "features": p["features"] or [],
                    "highlighted": idx == 1,  # Premium is recommended for new users
                    "entitlements": _entitlements(p["features"] or []),
                }
                for idx, p in enumerate(all_plans)
            ],
            "addons": ADDONS,
        }

    # --- Services (stub — maps to actual screens in the app) ---
    services = {
        "services": [
            {
                "id": "glucose",
                "category": "health",
                "title": "Glucose",
                "icon": "glucose",
                "status": "active",
                "statusLabel": "Active",
                "enabled": True,
                "primaryAction": {"label": "View", "screenId": "glucose"},
                "secondaryAction": None,
                "lockedReason": None,
            },
            {
                "id": "nutrition",
                "category": "health",
                "title": "Nutrition",
                "icon": "nutrition",
                "status": "active",
                "statusLabel": "Active",
                "enabled": True,
                "primaryAction": {"label": "Log Meal", "screenId": "nutrition"},
                "secondaryAction": None,
                "lockedReason": None,
            },
            {
                "id": "consultation",
                "category": "care",
                "title": "Consultation",
                "icon": "consultation",
                "status": "active",
                "statusLabel": "Active",
                "enabled": True,
                "primaryAction": {"label": "Book", "screenId": "consultation"},
                "secondaryAction": None,
                "lockedReason": None,
            },
        ]
    }

    return {
        "journey": journey,
        "subscription": subscription,
        "services": services,
        "questionnaire": questionnaire,
        "bodyMetrics": body_metrics,
        "profile": profile,
        "trackedUsers": [],
        "preferences": {
            "theme": "dark",
            "notificationsEnabled": True,
            "language": "en",
            "biometricAuth": False,
        },
        "serverTimestamp": int(time.time() * 1000),
    }
