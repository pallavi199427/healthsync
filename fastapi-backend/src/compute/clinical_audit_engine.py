from datetime import datetime, date
from statistics import mean, pstdev
from typing import List, Dict, Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import scipy.stats as stats
import pandas as pd
from collections import defaultdict

from ..utils.glucose_metrics_calculator import GLUCOSE_THRESHOLDS


class ClinicalAuditEngine:
    def __init__(self, repo, med_repo=None):
        """
        360-degree Metabolic Audit Engine.
        repo: HealthRepository — CGM, activity, and sensor session data.
        med_repo: QuestionnaireRepository — medication history.
        """
        self.repo = repo
        self.med_repo = med_repo

    async def get_clinical_audit(self, user_id: str, tz_name: str = "Asia/Kolkata") -> Dict[str, Any]:
        """
        Synthesises a 360° metabolic audit by comparing glycemic metrics across
        discrete CGM sensor wear windows (sourced from cgm_sensors table).
        """
        # 0. Validate timezone
        try:
            tz = ZoneInfo(tz_name)
        except (ZoneInfoNotFoundError, ValueError):
            tz = ZoneInfo("Asia/Kolkata")

        # 1. Fetch ground-truth sensor sessions from cgm_sensors table
        sessions = await self.repo.get_cgm_sensor_sessions(user_id)
        if not sessions:
            return {
                "status": "no_data",
                "message": "No CGM sensor sessions found. The patient needs at least one completed sensor wear window for an audit.",
                "sessions": [],
            }

        # 2. Compute per-session metrics for every wear window
        session_results = []
        for i, session in enumerate(sessions):
            metrics = await self._compute_period_metrics(user_id, session, tz)
            session_results.append({
                "label": f"Sensor {i + 1}",
                "serial": session["sensor_serial"],
                "vendor": session["vendor"],
                "start": session["start"],
                "end": session["end"],
                "metrics": metrics,  # None if data sufficiency < 70%
            })

        # 3. Identify valid sessions (≥70% data coverage)
        valid = [s for s in session_results if s["metrics"] is not None]
        if not valid:
            return {
                "status": "insufficient_data",
                "message": "All CGM sensor sessions have less than 70% data coverage — insufficient for a reliable audit.",
                "sessions": session_results,
            }

        # 4. Baseline = first valid session, Recent = last valid session
        baseline_entry = valid[0]
        recent_entry = valid[-1]
        baseline = baseline_entry["metrics"]
        recent = recent_entry["metrics"]

        # 5. Compute cross-domain correlations (lifestyle vs glycemia)
        correlations = await self._compute_correlations(
            user_id,
            {"start": baseline_entry["start"], "end": baseline_entry["end"]},
            {"start": recent_entry["start"], "end": recent_entry["end"]},
        )

        # 6. Medication tapering delta
        medication_delta = await self._get_medication_delta(user_id)

        return {
            "status": "ok",
            "summary": {
                "patient_id": user_id,
                "audit_date": datetime.now(tz).isoformat(),
                "session_count": len(sessions),
                "valid_session_count": len(valid),
                "baseline_label": baseline_entry["label"],
                "recent_label": recent_entry["label"],
                "baseline_dates": f"{baseline_entry['start']} to {baseline_entry['end']}",
                "recent_dates": f"{recent_entry['start']} to {recent_entry['end']}",
            },
            "sessions": session_results,
            "comparison": {
                "baseline": baseline,
                "recent": recent,
                "delta_tir": round(recent["tir_pct"] - baseline["tir_pct"], 1),
                "delta_gmi": round(recent["gmi"] - baseline["gmi"], 2),
                "delta_cv": round(recent["cv_pct"] - baseline["cv_pct"], 1),
                "delta_tbr": round(recent["tbr_pct"] - baseline["tbr_pct"], 1),
            },
            "correlations": correlations,
            "medication_delta": medication_delta,
        }

    # ─── Internal helpers ────────────────────────────────────────────────────

    def _calculate_tir(self, values: List[float]) -> float:
        if not values:
            return 0.0
        lo = GLUCOSE_THRESHOLDS["TARGET_LOW"]
        hi = GLUCOSE_THRESHOLDS["TARGET_HIGH"]
        return (len([v for v in values if lo <= v <= hi]) / len(values)) * 100

    async def _compute_period_metrics(
        self, user_id: str, period: Dict[str, str], tz: ZoneInfo
    ) -> Optional[Dict[str, Any]]:
        """
        Computes glycemic metrics for a single sensor wear period.
        Returns None if data sufficiency is below 70%.
        """
        res = await self.repo.get_glucose_readings(
            user_id, start_date=period["start"], end_date=period["end"]
        )
        readings = res.get("readings", [])
        values = [r["value"] for r in readings]

        if not values:
            return None

        # Data sufficiency: CGM should produce ~288 readings/day (every 5 min)
        days = (date.fromisoformat(period["end"]) - date.fromisoformat(period["start"])).days + 1
        expected = days * 288
        sufficiency = (len(values) / expected) * 100

        if sufficiency < 70:
            return None

        avg = mean(values)
        tir = self._calculate_tir(values)
        tbr = (len([v for v in values if v < 70]) / len(values)) * 100
        tar = (len([v for v in values if v > 180]) / len(values)) * 100
        gmi = (avg + 46.7) / 28.7
        cv = (pstdev(values) / avg) * 100 if len(values) > 1 else 0.0

        return {
            "avg": round(avg, 1),
            "tir_pct": round(tir, 1),
            "tbr_pct": round(tbr, 1),
            "tar_pct": round(tar, 1),
            "gmi": round(gmi, 2),
            "cv_pct": round(cv, 1),
            "reading_count": len(values),
            "data_sufficiency_pct": round(sufficiency, 1),
        }

    async def _compute_correlations(
        self, user_id: str, p1: Dict[str, str], p2: Dict[str, str]
    ) -> Dict[str, Any]:
        """
        Spearman rank correlation: Daily Steps/Carbs vs Daily TIR in each period.
        Computes deltas between periods and generates a clinical narrative.
        """

        async def get_period_stats(p):
            start_ymd = int(p["start"].replace("-", ""))
            end_ymd = int(p["end"].replace("-", ""))
            rows = await self.repo.get_daily_metrics_for_range(user_id, start_ymd, end_ymd)
            return {
                "steps": round(mean([r["steps_total"] or 0 for r in rows])) if rows else 0,
                "carbs": round(mean([r["carbs_total_g"] or 0 for r in rows])) if rows else 0,
                "rows": rows,
            }

        m1 = await get_period_stats(p1)
        m2 = await get_period_stats(p2)

        # Compute daily TIR for the recent period (p2) and align with activity/nutrition rows
        cgm_res = await self.repo.get_glucose_readings(
            user_id, start_date=p2["start"], end_date=p2["end"]
        )
        readings = cgm_res.get("readings", [])

        daily_cgm: Dict[str, List[float]] = defaultdict(list)
        for r in readings:
            day_str = r["timestamp"].split("T")[0]
            daily_cgm[day_str].append(r["value"])

        alignment = []
        for row in m2["rows"]:
            d_int = row["date_yyyymmdd"]
            d_str = f"{d_int // 10000:04d}-{(d_int % 10000) // 100:02d}-{d_int % 100:02d}"
            if d_str in daily_cgm:
                alignment.append({
                    "date": d_str,
                    "tir": self._calculate_tir(daily_cgm[d_str]),
                    "steps": row["steps_total"] or 0,
                    "carbs": row["carbs_total_g"] or 0,
                })

        # Spearman rank correlation (minimum 5 aligned days)
        corr_steps, p_steps = 0.0, 1.0
        corr_carbs, p_carbs = 0.0, 1.0
        if len(alignment) >= 5:
            df = pd.DataFrame(alignment)
            corr_steps, p_steps = stats.spearmanr(df["steps"], df["tir"])
            corr_carbs, p_carbs = stats.spearmanr(df["carbs"], df["tir"])

        # Narrative
        carb_diff = m2["carbs"] - m1["carbs"]
        step_diff = m2["steps"] - m1["steps"]
        carb_dir = "increased" if carb_diff > 0 else "decreased"
        step_dir = "increased" if step_diff > 0 else "decreased"

        insight_parts = [
            f"Daily activity {step_dir} by {abs(step_diff):,} steps while carb intake "
            f"{carb_dir} by {abs(carb_diff)}g between sessions."
        ]
        if abs(corr_steps) > 0.5 and p_steps < 0.1:
            impact = "positive" if corr_steps > 0 else "negative"
            insight_parts.append(
                f"Strong {impact} correlation found between activity and TIR (r={corr_steps:.2f})."
            )
        if abs(corr_carbs) > 0.5 and p_carbs < 0.1:
            impact = "positive" if corr_carbs > 0 else "negative"
            insight_parts.append(
                f"Carb intake shows a direct {impact} impact on glycemic stability (r={corr_carbs:.2f})."
            )

        return {
            "activity_delta": step_diff,
            "carb_delta": carb_diff,
            "baseline_steps": m1["steps"],
            "recent_steps": m2["steps"],
            "baseline_carbs": m1["carbs"],
            "recent_carbs": m2["carbs"],
            "correlation_steps": round(float(corr_steps), 3) if not pd.isna(corr_steps) else 0.0,
            "correlation_carbs": round(float(corr_carbs), 3) if not pd.isna(corr_carbs) else 0.0,
            "p_value_steps": round(float(p_steps), 3) if not pd.isna(p_steps) else 1.0,
            "insight": " ".join(insight_parts),
        }

    async def _get_medication_delta(self, user_id: str) -> List[Dict[str, Any]]:
        if not self.med_repo:
            return []

        uid_int = int(user_id) if user_id.isdigit() else None
        if not uid_int:
            return []

        history = await self.med_repo.get_medication_history(uid_int)
        deltas = []
        for h in history:
            action = h.get("action_type", "").lower()
            if action in ("update", "stop", "discontinue"):
                deltas.append({
                    "date": (
                        h["action_at"].isoformat()
                        if hasattr(h["action_at"], "isoformat")
                        else str(h["action_at"])
                    ),
                    "med": h["medication_name"],
                    "change": f"{h.get('action_type', 'Change')}: {h.get('dosage', 'New Dosage')}",
                    "reason": h.get("action_reason") or "Clinical optimization",
                })

        # Fall back to current active medications if no history changes found
        if not deltas:
            active = await self.med_repo.get_medications(uid_int, active_only=True)
            for m in active[:2]:
                deltas.append({
                    "date": (
                        m["start_date"].isoformat()
                        if hasattr(m["start_date"], "isoformat")
                        else str(m["start_date"])
                    ),
                    "med": m["medication_name"],
                    "change": f"Current Dose: {m['dosage']}",
                    "reason": "Baseline Maintenance",
                })

        return deltas[:5]
