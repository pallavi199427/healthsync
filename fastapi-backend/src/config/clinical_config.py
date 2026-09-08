"""
Clinical Config Loader
======================
Reads clinical_rules.yaml ONCE at process startup (lru_cache).
Engine services import load_clinical_config() — NEVER hardcode thresholds in Python.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import yaml


@lru_cache(maxsize=1)
def load_clinical_config() -> "ClinicalConfig":
    path = Path(__file__).parent / "clinical_rules.yaml"
    with open(path) as f:
        raw = yaml.safe_load(f)
    return ClinicalConfig(raw)


class ClinicalConfig:
    """Typed wrapper around clinical_rules.yaml. Zero hardcoded clinical values elsewhere."""

    def __init__(self, raw: dict) -> None:
        # ── Data sufficiency ──────────────────────────────────────────────
        ds = raw["data_sufficiency"]
        self.cgm_min_days: int        = ds["cgm_min_days_for_evaluable"]
        self.cgm_min_readings: int    = ds["cgm_min_readings_per_day"]
        self.cgm_grace_days: int      = ds["cgm_no_data_grace_period_days"]
        self.lab_staleness_days: int  = ds["lab_hba1c_staleness_days"]

        # ── Phase deadlines ───────────────────────────────────────────────
        # Stored as { "phase_1": {"warning_days": 30, "hard_days": 45}, ... }
        self.phase_deadlines: dict    = raw["phase_deadlines"]

        # ── Unlock criteria ───────────────────────────────────────────────
        pc = raw["phase_criteria"]
        p2 = pc["phase_2_unlock"]
        self.p2_weight_loss_pct: float = p2["weight_loss_pct"]
        self.p2_hba1c_drop_min: float  = p2["hba1c_drop_min"]
        self.p2_tir_min: float         = p2["tir_min_pct"]
        self.p2_tir_waived: bool       = p2["tir_waived_if_below_evaluable"]

        p3 = pc["phase_3_unlock"]
        self.p3_weight_regress_max: float = p3["weight_regression_max_kg"]
        self.p3_meds_required: bool       = p3["medications_tapered_required"]

        p4 = pc["phase_4_unlock"]
        self.p4_hba1c_target: float   = p4["lab_hba1c_target"]
        self.p4_gmi_accepted: bool    = p4["gmi_accepted_for_discharge"]

        # ── TIR range ─────────────────────────────────────────────────────
        tir = raw["tir_definition"]
        self.tir_low_mgdl: int        = tir["low_mgdl"]
        self.tir_high_mgdl: int       = tir["high_mgdl"]

        # ── GMI formula ───────────────────────────────────────────────────
        gmi = raw["gmi_formula"]
        self.gmi_intercept: float       = gmi["intercept"]
        self.gmi_coefficient: float     = gmi["coefficient"]
        self.glucose_conv_factor: float = gmi["glucose_conversion_factor"]

        # ── Scoring ───────────────────────────────────────────────────────
        sc = raw["scoring"]
        self.base_scores: dict          = sc["base_scores"]      # {"phase_1": 0, ...}
        self.max_pts: dict              = sc["intra_phase_max_pts"]
        self.penalty_lagging: int       = sc["penalties"]["lagging"]
        self.penalty_stalled: int       = sc["penalties"]["stalled"]

        # ── Fast-track ────────────────────────────────────────────────────
        ft = raw["fast_track_criteria"]
        self.ft_phase2_pct: float       = ft["phase_2_early_completion_pct"]
        self.ft_phase3_pct: float       = ft["phase_3_early_completion_pct"]

        # ── VFA population defaults ───────────────────────────────────────
        vfa = raw["vfa_healthy_thresholds_cm2"]
        self.vfa_default_male: float    = vfa["male"]
        self.vfa_default_female: float  = vfa["female"]

    def phase_deadline(self, phase: int) -> dict:
        """Helper: returns {"warning_days": N, "hard_days": N} for a given phase int."""
        return self.phase_deadlines[f"phase_{phase}"]

    def base_score(self, phase: int) -> int:
        return self.base_scores[f"phase_{phase}"]

    def vfa_default(self, sex: str | None) -> float:
        """Return population-level VFA threshold based on patient sex."""
        if sex and sex.lower() in ("female", "f"):
            return self.vfa_default_female
        return self.vfa_default_male  # default to male if unknown
