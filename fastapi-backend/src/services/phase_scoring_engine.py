"""
Phase Scoring Engine
====================
Pure, stateless scoring logic. No database access.
All thresholds come from ClinicalConfig (clinical_rules.yaml).
"""
from __future__ import annotations

from typing import Any

from ..config.clinical_config import load_clinical_config


class PhaseScoringEngine:
    """
    Computes the 0-100 Reversal Progress Score.

    Score anatomy:
        base score          Phase 2=25, Phase 3=50, Phase 4=75  (permanent, phase-entry bonus)
        weight sub-score    0-10 pts   (% of target weight loss achieved)
        HbA1c sub-score     0-10 pts   (% of 1.0pp drop achieved)
        TIR sub-score       0-5  pts   (always 0 if COLD_START or PARTIAL tier)
        time penalty        -5   pts   if LAGGING or STALLED
    """

    @staticmethod
    def compute(
        phase: int,
        status: str,
        targets: dict[str, Any],
        data: dict[str, Any],
        tier: str,
    ) -> tuple[int, dict]:
        cfg = load_clinical_config()

        base    = cfg.base_score(phase)
        w_pts   = PhaseScoringEngine._weight_score(targets, data, cfg)
        hba_pts = PhaseScoringEngine._hba1c_score(targets, data, tier, cfg)
        tir_pts = PhaseScoringEngine._tir_score(targets, data, tier, cfg)
        penalty = cfg.penalty_lagging if status in ("LAGGING", "STALLED") else 0

        total = max(0, min(100, base + w_pts + hba_pts + tir_pts + penalty))

        breakdown = {
            "base_pts":     base,
            "weight_pts":   w_pts,
            "hba1c_pts":    hba_pts,
            "tir_pts":      tir_pts,
            "penalty":      penalty,
            "total":        total,
            "hba1c_source": data.get("hba1c_source", "unknown"),
            "data_tier":    tier,
        }
        return total, breakdown

    # ── Sub-scorers ────────────────────────────────────────────────────────

    @staticmethod
    def _weight_score(
        targets: dict, data: dict, cfg
    ) -> int:
        """0–10 pts based on % of target weight loss achieved."""
        baseline = targets.get("baseline_weight_kg")
        target   = targets.get("phase2_weight_target_kg")
        current  = data.get("latest_weight_kg")

        if not all([baseline, target, current]):
            return 0

        target_loss  = baseline - target          # e.g. 95 - 90.25 = 4.75 kg
        actual_loss  = baseline - current         # e.g. 95 - 92    = 3.00 kg

        if target_loss <= 0:
            return 0

        ratio = min(1.0, max(0.0, actual_loss / target_loss))
        return round(ratio * cfg.max_pts["weight"])

    @staticmethod
    def _hba1c_score(
        targets: dict, data: dict, tier: str, cfg
    ) -> int:
        """0–10 pts based on HbA1c drop achieved vs target drop."""
        baseline     = targets.get("baseline_hba1c")
        target_drop  = targets.get("phase2_hba1c_drop_target", cfg.p2_hba1c_drop_min)
        hba1c_drop   = data.get("hba1c_drop_achieved")   # pre-computed by engine
        hba1c_source = data.get("hba1c_source", "insufficient_data")

        if hba1c_source == "insufficient_data" or hba1c_drop is None:
            return 0
        if not baseline or target_drop <= 0:
            return 0

        ratio = min(1.0, max(0.0, hba1c_drop / target_drop))
        return round(ratio * cfg.max_pts["hba1c"])

    @staticmethod
    def _tir_score(
        targets: dict, data: dict, tier: str, cfg
    ) -> int:
        """
        0–5 pts based on TIR %.
        ZERO if COLD_START or PARTIAL — patient hasn't accumulated enough CGM data yet.
        Never penalises for missing data.
        """
        if tier in ("COLD_START", "PARTIAL"):
            return 0

        tir     = data.get("tir_pct_14d") or 0
        target  = targets.get("target_tir_pct", cfg.p2_tir_min)

        if target <= 0:
            return 0

        ratio = min(1.0, max(0.0, tir / target))
        return round(ratio * cfg.max_pts["tir"])
