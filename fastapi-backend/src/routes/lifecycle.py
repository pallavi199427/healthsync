from __future__ import annotations

import json
import logging
from typing import Optional

from fastapi import APIRouter, Depends
from psycopg import AsyncConnection
from pydantic import BaseModel

from ..constants import api_path
from ..db import get_db
from ..exceptions import NotFoundError, ValidationError
from ..repositories import JourneyRepository
from ..repositories.phase_repo import PhaseRepository
from .deps import require_staff_actor

router = APIRouter(prefix=api_path("lifecycle"))
logger = logging.getLogger(__name__)

# Kept for validation; callers may still POST these values.
# They are translated into milestone updates rather than written to user_lifecycle.
VALID_STAGES = {
    "registered", "plan_selected", "payment_pending", "payment_done",
    "kit_dispatched", "kit_delivered", "blood_test_scheduled",
    "sample_collected", "report_ready", "active", "protocol_generated",
}

# Map a legacy stage to (milestone_key, milestone_status, partial_meta)
_STAGE_MAP: dict[str, tuple[str, str, dict]] = {
    "registered":            ("plan_subscribed",   "ACTION_REQUIRED", {}),
    "plan_selected":         ("plan_subscribed",   "IN_PROGRESS",     {}),
    "payment_pending":       ("plan_subscribed",   "IN_PROGRESS",     {}),
    "payment_done":          ("plan_subscribed",   "COMPLETED",       {}),
    "kit_dispatched":        ("logistics",         "IN_PROGRESS",     {"logistics": {"status": "shipped"}}),
    "kit_delivered":         ("logistics",         "COMPLETED",       {"logistics": {"status": "delivered"}}),
    "blood_test_scheduled":  ("medical_diagnostic","IN_PROGRESS",     {"diagnostic": {"status": "scheduled"}}),
    "sample_collected":      ("medical_diagnostic","IN_PROGRESS",     {"diagnostic": {"status": "pending_results"}}),
    "report_ready":          ("medical_diagnostic","COMPLETED",       {"diagnostic": {"status": "ready"}}),
    "active":                ("pairing",           "COMPLETED",       {}),
    "protocol_generated":    ("protocol",          "COMPLETED",       {}),
}


class StageUpdateRequest(BaseModel):
    stage: str
    notes: Optional[str] = None
    updated_by: Optional[str] = None
    # optional rich fields callers may send alongside a stage update
    tracking_number: Optional[str] = None
    test_scheduled_at: Optional[str] = None  # ISO string
    hba1c: Optional[float] = None


class MarkActiveRequest(BaseModel):
    updated_by: Optional[str] = None
    reason: Optional[str] = None


class MarkProtocolReadyRequest(BaseModel):
    updated_by: Optional[str] = None
    reason: Optional[str] = None


@router.get("/{user_id}")
async def get_lifecycle(
    user_id: int,
    conn: AsyncConnection = Depends(get_db),
    actor: str = Depends(require_staff_actor),
):
    """Return a lifecycle-shaped response derived from journey_milestones."""
    milestones = await JourneyRepository.get_user_journey(conn, user_id)
    if not milestones:
        raise NotFoundError("lifecycle_not_found")

    # Derive a legacy-compatible stage from milestone statuses
    current = next((m for m in milestones if m["status"] != "COMPLETED"), milestones[-1])
    key = current["milestone_key"]
    meta = current.get("meta") or {}

    # Map back to a legacy stage string
    _KEY_TO_STAGE = {
        "plan_subscribed":   "payment_done",
        "welcome_call":      "payment_done",
        "medical_diagnostic": (
            "report_ready" if (meta.get("diagnostic") or {}).get("status") == "ready"
            else "blood_test_scheduled"
        ),
        "logistics": (
            "kit_delivered" if (meta.get("logistics") or {}).get("status") == "delivered"
            else "kit_dispatched"
        ),
        "pairing":       "active",
        "assessment":    "active",
        "consultation":  "active",
        "protocol":      "protocol_generated",
    }

    stage = _KEY_TO_STAGE.get(key, "registered")
    if callable(stage):
        stage = stage()

    diag_meta = meta.get("diagnostic") or {}
    log_meta = meta.get("logistics") or {}

    pairing_ms = next((m for m in milestones if m["milestone_key"] == "pairing"), None)
    protocol_ms = next((m for m in milestones if m["milestone_key"] == "protocol"), None)

    plan_row = await JourneyRepository.get_active_plan_meta(conn, user_id)

    return {
        "stage": stage,
        "data_flowing": pairing_ms and pairing_ms["status"] == "COMPLETED",
        "protocol_ready": protocol_ms and protocol_ms["status"] == "COMPLETED",
        "plan_status": plan_row["status"] if plan_row else None,
        "current_plan_id": plan_row["user_plan_id"] if plan_row else None,
        "test_scheduled_at": (
            str(diag_meta["appointmentTs"]) if diag_meta.get("appointmentTs") else None
        ),
        "hba1c": diag_meta.get("hba1c"),
        "tracking_number": log_meta.get("shipmentId"),
    }


@router.post("/{user_id}/stage")
async def update_stage(
    user_id: int,
    body: StageUpdateRequest,
    conn: AsyncConnection = Depends(get_db),
    actor: str = Depends(require_staff_actor),
):
    """Translate a legacy stage update into journey_milestones writes."""
    if body.stage not in VALID_STAGES:
        raise ValidationError(f"Invalid stage '{body.stage}'. Valid: {sorted(VALID_STAGES)}")

    milestone_key, milestone_status, base_meta = _STAGE_MAP[body.stage]

    # Merge any rich fields the caller sent
    extra_meta: dict = {}
    if body.tracking_number:
        extra_meta.setdefault("logistics", {})["shipmentId"] = body.tracking_number
    if body.test_scheduled_at:
        import datetime as dt
        try:
            ts = int(dt.datetime.fromisoformat(body.test_scheduled_at).timestamp() * 1000)
        except ValueError:
            ts = None
        if ts:
            extra_meta.setdefault("diagnostic", {})["appointmentTs"] = ts
    if body.hba1c is not None:
        extra_meta.setdefault("diagnostic", {})["hba1c"] = body.hba1c

    merged_meta = {**base_meta}
    for k, v in extra_meta.items():
        merged_meta.setdefault(k, {}).update(v)

    await JourneyRepository.update_milestone_status(
        conn, user_id, milestone_key, milestone_status,
        meta=merged_meta if merged_meta else None,
        updated_by=actor,
        audit_reason=body.notes,
    )

    logger.info("Stage update user=%s stage=%s -> milestone=%s/%s by=%s reason=%s",
                user_id, body.stage, milestone_key, milestone_status, actor, body.notes)
    return {"ok": True, "user_id": user_id, "stage": body.stage}


@router.post("/{user_id}/mark-active")
async def mark_data_flowing(
    user_id: int,
    body: MarkActiveRequest = None,
    conn: AsyncConnection = Depends(get_db),
    actor: str = Depends(require_staff_actor),
):
    await JourneyRepository.complete_milestone(
        conn,
        user_id,
        "pairing",
        updated_by=actor,
        audit_reason=(body.reason if body else None),
    )
    logger.info("Marked pairing COMPLETED (data flowing) for user=%s by=%s", user_id, actor)
    return {"ok": True, "stage": "active"}


@router.post("/{user_id}/mark-protocol-ready")
async def mark_protocol_ready(
    user_id: int,
    body: MarkProtocolReadyRequest = None,
    conn: AsyncConnection = Depends(get_db),
    actor: str = Depends(require_staff_actor),
):
    await JourneyRepository.complete_milestone(
        conn,
        user_id,
        "protocol",
        updated_by=actor,
        audit_reason=(body.reason if body else None),
    )
    await PhaseRepository.enroll_patient(conn, user_id, changed_by=actor)
    logger.info("Marked protocol COMPLETED and enrolled user=%s in phase engine by=%s", user_id, actor)
    return {"ok": True, "stage": "protocol_generated"}
