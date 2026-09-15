"""
Phase Routes
=============
5 endpoints for the Phase Progression Engine.

GET  /api/phases/{user_id}                 — phase snapshot for UI
POST /api/phases/{user_id}/enroll          — enrol patient (auto or manual)
POST /api/phases/{user_id}/confirm-baseline — doctor locks Phase 1 baseline → advances to Phase 2
POST /api/phases/{user_id}/mark-medications-tapered — Phase 3→4 prerequisite flag
POST /api/phases/{user_id}/override-status — doctor unblocks a STALLED patient
POST /api/phases/{user_id}/evaluate        — manual trigger (dev / doctor override)
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends
from psycopg import AsyncConnection
from pydantic import BaseModel, Field

from ..constants import api_path
from ..db import get_db
from ..exceptions import NotFoundError, ValidationError, InternalServerError
from ..repositories.phase_repo import PhaseRepository
from ..services.phase_engine_service import PhaseEngineService
from ..config.clinical_config import load_clinical_config
from .deps import require_staff_actor

router = APIRouter(prefix=api_path("phases"), tags=["phases"])
logger = logging.getLogger(__name__)


def _compute_deadline_dt(phase: int, cfg) -> Optional[datetime]:
    hard_days = cfg.phase_deadline(phase)["hard_days"]
    if hard_days >= 9999:
        return None
    return datetime.now(timezone.utc) + timedelta(days=hard_days)


# ── Request schemas ────────────────────────────────────────────────────────────

class ConfirmBaselineRequest(BaseModel):
    baseline_weight_kg:        float = Field(..., gt=0)
    baseline_hba1c:            float = Field(..., gt=0, lt=20)
    baseline_vfa_cm2:          float = Field(..., gt=0)
    phase2_weight_target_kg:   float = Field(..., gt=0)
    phase2_hba1c_drop_target:  float = Field(..., gt=0)
    healthy_vfa_threshold_cm2: float = Field(..., gt=0)
    target_tir_pct:            float = Field(75.0, ge=0, le=100)
    updated_by: Optional[str] = None


class OverrideStatusRequest(BaseModel):
    new_status: str = Field(..., pattern="^(ON_TRACK|AWAITING_DATA)$")
    notes:      str = Field(..., min_length=5)
    updated_by: Optional[str] = None


class EnrollRequest(BaseModel):
    updated_by: Optional[str] = "system"


# ── Helpers ────────────────────────────────────────────────────────────────────

def _format_phase_response(record: dict, history: list[dict]) -> dict:
    """Build the canonical API response from a phase_tracking row + history."""
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)

    started_at   = record["phase_started_at"]
    deadline_at  = record["phase_deadline_at"]
    days_in      = (now - started_at).days if started_at else 0
    days_remaining = (deadline_at - now).days if deadline_at else None

    return {
        "user_id":             record["user_id"],
        "currentPhase":        record["current_phase"],
        "phaseStatus":         record["phase_status"],
        "dataTier":            record["data_tier"],
        "cgmDaysAvailable":    record["cgm_days_available"],
        "reversalScore":       record["reversal_score"],
        "scoreBreakdown":      record["score_breakdown"] or {},
        "daysInPhase":         days_in,
        "daysRemaining":       days_remaining,
        "phaseStartedAt":      started_at.isoformat() if started_at else None,
        "phaseDeadlineAt":     deadline_at.isoformat() if deadline_at else None,
        "lastLabHba1c":        float(record["last_lab_hba1c"]) if record.get("last_lab_hba1c") else None,
        "lastLabHba1cDate":    record["last_lab_hba1c_date"].isoformat() if record.get("last_lab_hba1c_date") else None,
        "baselineLocked":      record["baseline_locked"],
        "personalizedTargets": record["personalized_targets"] or {},
        "lastEvaluatedAt":     record["last_evaluated_at"].isoformat() if record.get("last_evaluated_at") else None,
        "phaseHistory":        [
            {
                "fromPhase":   h["from_phase"],
                "toPhase":     h["to_phase"],
                "fromStatus":  h["from_status"],
                "toStatus":    h["to_status"],
                "reason":      h["reason"],
                "changedBy":   h["changed_by"],
                "score":       h["score_at_change"],
                "notes":       h["notes"],
                "changedAt":   h["changed_at"].isoformat() if h.get("changed_at") else None,
            }
            for h in history
        ],
    }


# ── Routes ─────────────────────────────────────────────────────────────────────

@router.get("/{user_id}")
async def get_phase(
    user_id: int,
    conn:    AsyncConnection = Depends(get_db),
    actor: str = Depends(require_staff_actor),
):
    """Return the full phase snapshot including score breakdown and last 10 history events."""
    try:
        record = await PhaseRepository.get_phase_record(conn, user_id)
        if not record:
            raise NotFoundError("phase_not_found")

        history = await PhaseRepository.get_phase_history(conn, user_id, limit=10)
        response = _format_phase_response(record, history)

        data_snap = await PhaseRepository.get_data_sufficiency(conn, user_id)
        response["latestWeightKg"] = data_snap.get("latest_weight_kg")
        response["latestVfaCm2"]   = data_snap.get("latest_vfa_cm2")

        return response
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to fetch phase for user=%s", user_id)
        raise InternalServerError("Failed to fetch phase data") from e


@router.post("/{user_id}/enroll")
async def enroll_patient(
    user_id: int,
    body:    EnrollRequest = EnrollRequest(),
    conn:    AsyncConnection = Depends(get_db),
    actor:   str = Depends(require_staff_actor),
):
    """
    Enrol patient in the Phase Progression Engine at Phase 1.
    Idempotent — safe to call multiple times.
    Typically triggered automatically when the `protocol` journey milestone completes.
    """
    try:
        record = await PhaseRepository.enroll_patient(conn, user_id, changed_by=actor)
        history = await PhaseRepository.get_phase_history(conn, user_id, limit=5)
        logger.info("Patient enrolled in phase engine user=%s by=%s", user_id, actor)
        return _format_phase_response(record, history)
    except Exception as e:
        logger.exception("Failed to enroll patient user=%s", user_id)
        raise InternalServerError("Failed to enroll patient") from e


@router.post("/{user_id}/confirm-baseline")
async def confirm_baseline(
    user_id: int,
    body:    ConfirmBaselineRequest,
    conn:    AsyncConnection = Depends(get_db),
    actor:   str = Depends(require_staff_actor),
):
    """
    Doctor locks Phase 1 baseline values and advances patient to Phase 2.
    One-time action — cannot be reversed once locked.
    Pre-fills healthy_vfa_threshold_cm2 from population defaults if not overridden.
    """
    try:
        record = await PhaseRepository.get_phase_record(conn, user_id)
        if not record:
            raise NotFoundError("phase_not_found")
        if record["baseline_locked"]:
            raise ValidationError("Baseline already confirmed for this patient.")

        targets = {
            "baseline_weight_kg":        body.baseline_weight_kg,
            "baseline_hba1c":            body.baseline_hba1c,
            "baseline_vfa_cm2":          body.baseline_vfa_cm2,
            "phase2_weight_target_kg":   body.phase2_weight_target_kg,
            "phase2_hba1c_drop_target":  body.phase2_hba1c_drop_target,
            "healthy_vfa_threshold_cm2": body.healthy_vfa_threshold_cm2,
            "target_tir_pct":            body.target_tir_pct,
        }

        updated = await PhaseRepository.lock_baseline(
            conn, user_id,
            targets=targets,
            changed_by=actor,
        )
        history = await PhaseRepository.get_phase_history(conn, user_id, limit=5)
        logger.info("Baseline confirmed user=%s by=%s", user_id, actor)
        return _format_phase_response(updated, history)
    except (NotFoundError, ValidationError):
        raise
    except Exception as e:
        logger.exception("Failed to confirm baseline user=%s", user_id)
        raise InternalServerError("Failed to confirm baseline") from e


@router.post("/{user_id}/mark-medications-tapered")
async def mark_medications_tapered(
    user_id:    int,
    conn:       AsyncConnection = Depends(get_db),
    actor:      str = Depends(require_staff_actor),
):
    """
    Doctor flags that the patient's diabetes medications have been successfully tapered.
    Required prerequisite for Phase 3 → 4 advancement.
    """
    try:
        record = await PhaseRepository.get_phase_record(conn, user_id)
        if not record:
            raise NotFoundError("phase_not_found")
        if record["current_phase"] < 3:
            raise ValidationError("Medication tapering is only relevant in Phase 3.")

        await PhaseRepository.mark_medications_tapered(conn, user_id, changed_by=actor)
        logger.info("Medications marked tapered user=%s by=%s", user_id, actor)
        return {"ok": True, "user_id": user_id, "message": "Medications marked as tapered."}
    except (NotFoundError, ValidationError):
        raise
    except Exception as e:
        logger.exception("Failed to mark medications tapered user=%s", user_id)
        raise InternalServerError("Failed to mark medications tapered") from e


@router.post("/{user_id}/confirm-advance")
async def confirm_advance(
    user_id:    int,
    conn:       AsyncConnection = Depends(get_db),
    actor:      str = Depends(require_staff_actor),
):
    """
    Doctor confirms phase advance after engine has set status to CRITERIA_MET.
    Moves patient from phase N → N+1.
    """
    try:
        record = await PhaseRepository.get_phase_record(conn, user_id)
        if not record:
            raise NotFoundError("phase_not_found")
        if record["phase_status"] != "CRITERIA_MET":
            raise ValidationError("Patient is not ready to advance (status must be CRITERIA_MET).")
        if record["current_phase"] >= 4:
            raise ValidationError("Patient is already in Phase 4 (Maintenance).")

        next_phase   = record["current_phase"] + 1
        new_deadline = _compute_deadline_dt(next_phase, load_clinical_config())

        updated = await PhaseRepository.advance_phase(
            conn, user_id,
            new_phase=next_phase,
            new_status="ON_TRACK",
            deadline_at=new_deadline,
            reason="doctor_confirmed_advance",
            changed_by=actor,
            score=record["reversal_score"],
        )
        history = await PhaseRepository.get_phase_history(conn, user_id, limit=5)
        logger.info("Doctor confirmed advance user=%s → phase=%s by=%s", user_id, next_phase, actor)
        return _format_phase_response(updated, history)
    except (NotFoundError, ValidationError):
        raise
    except Exception as e:
        logger.exception("Failed to confirm advance user=%s", user_id)
        raise InternalServerError("Failed to confirm phase advance") from e


@router.post("/{user_id}/override-status")
async def override_status(
    user_id: int,
    body:    OverrideStatusRequest,
    conn:    AsyncConnection = Depends(get_db),
    actor:   str = Depends(require_staff_actor),
):
    """
    Doctor manually overrides a STALLED or LAGGING patient back to ON_TRACK.
    Writes an audit row with reason='doctor_manual_override' and the doctor's notes.
    This is the clinical escape hatch — ensures a doctor always has a way forward.
    """
    try:
        record = await PhaseRepository.get_phase_record(conn, user_id)
        if not record:
            raise NotFoundError("phase_not_found")

        updated = await PhaseRepository.override_status(
            conn, user_id,
            new_status=body.new_status,
            changed_by=actor,
            notes=body.notes,
        )
        history = await PhaseRepository.get_phase_history(conn, user_id, limit=5)
        logger.info(
            "Phase status overridden user=%s → %s by=%s",
            user_id, body.new_status, actor,
        )
        return _format_phase_response(updated, history)
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to override phase status user=%s", user_id)
        raise InternalServerError("Failed to override phase status") from e


@router.post("/{user_id}/evaluate")
async def manual_evaluate(
    user_id: int,
    conn:    AsyncConnection = Depends(get_db),
    actor:   str = Depends(require_staff_actor),
):
    """
    Manually trigger the phase evaluator for a single patient.
    Useful for development, QA, and doctor review sessions.
    """
    try:
        record = await PhaseRepository.get_phase_record(conn, user_id)
        if not record:
            raise NotFoundError("phase_not_found")

        engine = PhaseEngineService()
        await engine.evaluate_patient(conn, user_id)
        logger.info("Manual phase evaluation triggered user=%s by=%s", user_id, actor)

        record  = await PhaseRepository.get_phase_record(conn, user_id)
        history = await PhaseRepository.get_phase_history(conn, user_id, limit=5)
        return _format_phase_response(record, history)
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to evaluate patient user=%s", user_id)
        raise InternalServerError("Failed to run phase evaluation") from e
