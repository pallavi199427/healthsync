"""
Phase Engine Service
====================
State machine that evaluates every patient nightly.

Evaluation flow per patient:
  1. Fetch phase record + data sufficiency snapshot
  2. Classify data tier  (COLD_START → PARTIAL → EVALUABLE → RICHLY_MONITORED)
  3. Resolve HbA1c       (lab preferred → GMI fallback)
  4. Determine status    (AWAITING_DATA / ON_TRACK / FAST_TRACK / LAGGING / STALLED)
  5. Compute score       (PhaseScoringEngine)
  6. Write back          (update_evaluation_result)
  7. Auto-advance phase  (if criteria fully met — except Phase 1 which is doctor-gated)

All clinical thresholds come from ClinicalConfig (clinical_rules.yaml).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from psycopg import AsyncConnection

from ..config.clinical_config import load_clinical_config
from ..repositories.phase_repo import PhaseRepository
from .phase_scoring_engine import PhaseScoringEngine

logger = logging.getLogger(__name__)

# Data tier ordering (higher index = more data)
_TIER_RANK = {"COLD_START": 0, "PARTIAL": 1, "EVALUABLE": 2, "RICHLY_MONITORED": 3}


class PhaseEngineService:
    """Stateless service — instantiate per evaluation run."""

    # ── Public entry point ─────────────────────────────────────────────────

    async def evaluate_patient(
        self, conn: AsyncConnection, user_id: int
    ) -> Optional[dict]:
        cfg    = load_clinical_config()
        record = await PhaseRepository.get_phase_record(conn, user_id)

        if not record:
            logger.debug("No phase record for user=%s — skipping", user_id)
            return None

        # Pull all available clinical data
        raw_data = await PhaseRepository.get_data_sufficiency(conn, user_id)

        # Classify data tier
        tier     = self._classify_tier(raw_data, cfg)
        cgm_days = raw_data.get("cgm_days", 0) or 0

        # Resolve HbA1c (lab → GMI) and attach source to data dict
        data = dict(raw_data)
        hba1c_drop, hba1c_source = self._resolve_hba1c(data, record["personalized_targets"], tier, cfg)
        data["hba1c_drop_achieved"] = hba1c_drop
        data["hba1c_source"]        = hba1c_source

        phase   = record["current_phase"]
        targets = record["personalized_targets"] or {}

        # ── Phase 1: no clinical evaluation, just track data arrival ──────
        if phase == 1:
            status = "AWAITING_DATA" if tier == "COLD_START" else "ON_TRACK"
            await PhaseRepository.update_evaluation_result(
                conn, user_id,
                status=status, tier=tier, cgm_days=cgm_days,
                score=0, breakdown={"note": "Phase 1 baseline period"},
                lab_hba1c=data.get("last_lab_hba1c"),
                lab_date=data.get("last_lab_hba1c_date"),
            )
            logger.info("Phase 1 eval user=%s tier=%s status=%s", user_id, tier, status)
            return {"user_id": user_id, "phase": 1, "status": status, "tier": tier}

        # ── Phase 2-4: evaluate against clinical criteria and deadlines ───
        # Guard: baseline must be locked before Phase 2+ evaluation
        if not record.get("baseline_locked"):
            logger.warning("user=%s in phase %s but baseline not locked — skipping", user_id, phase)
            return None

        days_in       = (datetime.now(timezone.utc) - record["phase_started_at"]).days
        deadlines     = cfg.phase_deadline(phase)
        record_status = record["phase_status"]
        status        = self._determine_status(phase, days_in, tier, targets, data, deadlines, cfg, record_status)

        score, breakdown = PhaseScoringEngine.compute(phase, status, targets, data, tier)

        await PhaseRepository.update_evaluation_result(
            conn, user_id,
            status=status, tier=tier, cgm_days=cgm_days,
            score=score, breakdown=breakdown,
            lab_hba1c=data.get("last_lab_hba1c"),
            lab_date=data.get("last_lab_hba1c_date"),
        )

        # ── Flag criteria met — doctor must confirm advance ───────────────
        # Phase transitions are never automatic; the engine sets CRITERIA_MET
        # and a doctor calls /confirm-advance to move the patient forward.
        if (
            status not in ("STALLED", "AWAITING_DATA", "LAGGING", "CRITERIA_MET")
            and self._criteria_fully_met(phase, targets, data, tier, cfg)
            and phase < 4
        ):
            status = "CRITERIA_MET"
            await PhaseRepository.update_evaluation_result(
                conn, user_id,
                status=status, tier=tier, cgm_days=cgm_days,
                score=score, breakdown=breakdown,
                lab_hba1c=data.get("last_lab_hba1c"),
                lab_date=data.get("last_lab_hba1c_date"),
            )
            logger.info(
                "Criteria met user=%s phase=%s — awaiting doctor confirmation",
                user_id, phase,
            )

        logger.info(
            "Eval complete user=%s phase=%s status=%s tier=%s score=%s hba1c_src=%s",
            user_id, phase, status, tier, score, hba1c_source,
        )
        return {
            "user_id": user_id, "phase": phase, "status": status,
            "tier": tier, "score": score, "hba1c_source": hba1c_source,
        }

    # ── Data tier classifier ───────────────────────────────────────────────

    def _classify_tier(self, data: dict, cfg) -> str:
        cgm_days    = data.get("cgm_days", 0) or 0
        lab_fresh   = data.get("lab_is_fresh", False)
        min_days    = cfg.cgm_min_days

        if cgm_days < 3:
            return "COLD_START"
        elif cgm_days < min_days:
            return "PARTIAL"
        elif lab_fresh:
            return "RICHLY_MONITORED"
        else:
            return "EVALUABLE"

    # ── HbA1c resolver (lab preferred → GMI fallback) ────────────────────

    def _resolve_hba1c(
        self, data: dict, targets: dict, tier: str, cfg
    ) -> tuple[Optional[float], str]:
        """
        Returns (drop_achieved, source_label).
        drop_achieved = baseline_hba1c - current_hba1c  (positive = improvement)
        """
        baseline = targets.get("baseline_hba1c") if targets else None
        if not baseline:
            return None, "no_baseline"

        # Priority 1: fresh lab result
        if data.get("last_lab_hba1c") and data.get("lab_is_fresh"):
            drop = baseline - data["last_lab_hba1c"]
            return round(drop, 2), "lab_report"

        # Priority 2: GMI from CGM (only when EVALUABLE+)
        if tier in ("EVALUABLE", "RICHLY_MONITORED"):
            mean_mgdl = data.get("mean_glucose_mgdl")
            if mean_mgdl:
                mean_mmol = mean_mgdl / cfg.glucose_conv_factor
                e_hba1c   = cfg.gmi_intercept + cfg.gmi_coefficient * mean_mmol
                drop      = baseline - e_hba1c
                return round(drop, 2), "cgm_derived_gmi"

        return None, "insufficient_data"

    # ── Status determination ───────────────────────────────────────────────

    def _determine_status(
        self,
        phase: int,
        days_in: int,
        tier: str,
        targets: dict,
        data: dict,
        deadlines: dict,
        cfg,
        record_status: str = "ON_TRACK",
    ) -> str:
        # No data yet → wait; apply grace period before flagging
        if tier in ("COLD_START", "PARTIAL"):
            if days_in > cfg.cgm_grace_days:
                return "LAGGING"   # been in phase X days, still no CGM
            return "AWAITING_DATA"

        # Hard deadline breached
        if days_in > deadlines["hard_days"]:
            return "STALLED"

        # Already flagged as criteria met — keep until doctor confirms
        if record_status == "CRITERIA_MET" and self._criteria_fully_met(phase, targets, data, tier, cfg):
            return "CRITERIA_MET"

        # Clinical criteria check
        criteria_ok = self._criteria_fully_met(phase, targets, data, tier, cfg)

        # Past warning threshold and not yet meeting criteria
        if days_in > deadlines["warning_days"] and not criteria_ok:
            return "LAGGING"

        return "ON_TRACK"

    # ── Clinical criteria ─────────────────────────────────────────────────

    def _criteria_fully_met(
        self, phase: int, targets: dict, data: dict, tier: str, cfg
    ) -> bool:
        if phase == 2:
            return self._phase2_criteria(targets, data, tier, cfg)
        elif phase == 3:
            return self._phase3_criteria(targets, data, cfg)
        elif phase == 4:
            return self._phase4_criteria(data, cfg)
        return False

    def _phase2_criteria(self, targets: dict, data: dict, tier: str, cfg) -> bool:
        # Weight loss >= 5% baseline
        baseline_w = targets.get("baseline_weight_kg")
        target_w   = targets.get("phase2_weight_target_kg")
        current_w  = data.get("latest_weight_kg")
        if not all([baseline_w, target_w, current_w]):
            return False
        weight_ok = current_w <= target_w

        # HbA1c drop >= 1.0pp (lab preferred, GMI fallback)
        drop      = data.get("hba1c_drop_achieved")
        source    = data.get("hba1c_source", "insufficient_data")
        hba1c_ok  = (
            drop is not None
            and drop >= cfg.p2_hba1c_drop_min
            and source != "insufficient_data"
        )

        # TIR >= 75% — waived if data insufficient (patient not penalised for cold start)
        if cfg.p2_tir_waived and tier in ("COLD_START", "PARTIAL"):
            tir_ok = True
        else:
            tir_ok = (data.get("tir_pct_14d") or 0) >= cfg.p2_tir_min

        return weight_ok and hba1c_ok and tir_ok

    def _phase3_criteria(self, targets: dict, data: dict, cfg) -> bool:
        # VFA below healthy threshold
        vfa         = data.get("latest_vfa_cm2")
        vfa_thresh  = targets.get("healthy_vfa_threshold_cm2")
        vfa_ok      = (vfa is not None and vfa_thresh is not None and vfa <= vfa_thresh)

        # No excessive weight regression from Phase 2 minimum
        baseline_w  = targets.get("baseline_weight_kg")
        phase2_min_w= targets.get("phase2_achieved_min_weight_kg")  # written at Phase 2 exit
        current_w   = data.get("latest_weight_kg")
        if phase2_min_w and current_w:
            weight_ok = (current_w - phase2_min_w) <= cfg.p3_weight_regress_max
        else:
            weight_ok = True  # can't evaluate without data → don't block

        # Medications tapered flag set by doctor
        meds_ok = targets.get("medications_tapered", False) if cfg.p3_meds_required else True

        return vfa_ok and weight_ok and meds_ok

    def _phase4_criteria(self, data: dict, cfg) -> bool:
        """Phase 4: requires real lab HbA1c < 6.5%. GMI explicitly not accepted."""
        if not data.get("lab_is_fresh"):
            return False  # must have a recent lab draw
        if cfg.p4_gmi_accepted is False and data.get("hba1c_source") != "lab_report":
            return False
        lab_hba1c = data.get("last_lab_hba1c")
        return lab_hba1c is not None and lab_hba1c < cfg.p4_hba1c_target

    # ── Helpers ───────────────────────────────────────────────────────────

    def _advance_reason(self, phase: int, days_in: int, deadlines: dict, cfg) -> str:
        hard = deadlines["hard_days"]
        if hard > 0:
            pct = days_in / hard * 100
            ft_threshold = (
                cfg.ft_phase2_pct if phase == 2 else cfg.ft_phase3_pct
            )
            if pct <= ft_threshold:
                return "fast_track"
        return "criteria_met"

    def _compute_deadline(self, phase: int, cfg) -> Optional[datetime]:
        if phase > 4:
            return None
        hard_days = cfg.phase_deadline(phase)["hard_days"]
        if hard_days >= 9999:
            return None  # Phase 4 maintenance — no deadline
        return datetime.now(timezone.utc) + timedelta(days=hard_days)
