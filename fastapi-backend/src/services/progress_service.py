"""
Progress Service — Computes dynamic patient progress from biomedical data.
Extracted from routes/health.py:_compute_dynamic_progress for modularity.
"""
import asyncio
import logging
from collections import defaultdict
from datetime import datetime, date, timedelta, timezone
from typing import Optional, Dict, List, Any

from ..repositories import (
    HealthRepository, BodyMetricsRepository, QuestionnaireRepository,
    DashboardRepository, NutritionRepository
)
from ..utils.glucose_metrics_calculator import calculate_time_in_range, calculate_average_and_cv
from ..protocol_engines.scoring import compute_scores

logger = logging.getLogger(__name__)


class ProgressService:
    """Computes comprehensive patient progress data from multi-source biomedical records."""

    def __init__(
        self,
        health_repo: HealthRepository,
        body_metrics_repo: BodyMetricsRepository,
        questionnaire_repo: QuestionnaireRepository,
        dashboard_repo: DashboardRepository,
        nutrition_repo: NutritionRepository,
    ):
        self.health_repo = health_repo
        self.body_metrics_repo = body_metrics_repo
        self.questionnaire_repo = questionnaire_repo
        self.dashboard_repo = dashboard_repo
        self.nutrition_repo = nutrition_repo

    async def compute_progress(self, user_id: str) -> Optional[Dict[str, Any]]:
        """
        Compute per-user dynamic progress data from real database records.
        Returns the full ProgressData dict, or None if the user has no meaningful data.
        """
        # ── 1. Weekly date anchors (7 Mondays) ────────────────────────────────────
        today = date.today()
        week_anchor = today - timedelta(days=today.weekday())
        weekly_dates = [(week_anchor - timedelta(weeks=i)).isoformat() for i in range(6, -1, -1)]
        start_str = weekly_dates[0]
        end_str = (today + timedelta(days=1)).isoformat()

        # ── 2. Fetch all data sources in parallel ─────────────────────────────────
        async def _safe(coro):
            try:
                return await coro
            except Exception as e:
                logger.warning(f"Progress service data fetch failed: {e}")
                return None

        uid_int = int(user_id) if user_id.isdigit() else None

        async def _none():
            return None

        glucose_result, body_metrics_list, patient_info, medications_list = await asyncio.gather(
            _safe(self.health_repo.get_glucose_readings(
                user_id=user_id,
                start_date=start_str,
                end_date=end_str,
                limit=None,
                timezone_str="Asia/Kolkata",
            )),
            _safe(self.body_metrics_repo.get_body_metrics(uid_int, limit=50)) if uid_int else _none(),
            _safe(self.dashboard_repo.get_patient_info(uid_int)) if uid_int else _none(),
            _safe(self.questionnaire_repo.get_medications(uid_int)) if uid_int else _none(),
        )

        all_readings = (glucose_result or {}).get("readings", [])

        # Guard: need at least CGM or body data to compute meaningful metrics
        has_cgm = bool(all_readings)
        has_body = bool(body_metrics_list)
        has_patient = bool(patient_info)
        if not has_patient or not any([has_cgm, has_body]):
            return None

        # ── 3. Nutrition: fetch daily metrics for 7-week window ───────────────────
        all_days_yyyymmdd = self._enumerate_days(weekly_dates, today)
        nutrition_rows = await _safe(
            self.health_repo.get_metrics_for_days(user_id=user_id, days=all_days_yyyymmdd, since_unix=None)
        ) or []
        nutrition_by_date = self._aggregate_nutrition(nutrition_rows)

        # ── 4. CGM 7-week metrics ────────────────────────────────────────────────
        (tir_values, avg_values, cv_values, hba1c_values,
         fasting_values, dawn_values) = self._compute_cgm_metrics(all_readings, weekly_dates, end_str)

        # ── 5. Body metrics weekly lookup ─────────────────────────────────────────
        weight_values, vfa_values = self._compute_body_metrics(body_metrics_list or [], weekly_dates)

        # ── 6. Nutrition weekly aggregates ────────────────────────────────────────
        estimated_tdee = self._estimate_tdee(weight_values)
        calorie_values, protein_values = self._compute_nutrition_metrics(
            nutrition_by_date, weekly_dates, today
        )
        deficit_values = self._compute_deficit(calorie_values, estimated_tdee)

        # ── 7. User info ──────────────────────────────────────────────────────────
        name, program_day, phase, phase_description = self._compute_user_phase(patient_info, today)

        # ── 8. Medications ────────────────────────────────────────────────────────
        medications = self._compute_medications(medications_list or [])

        # ── 9. Reversal score ─────────────────────────────────────────────────────
        reversal_score = self._compute_reversal_score(tir_values, hba1c_values, cv_values, fasting_values, medications)

        # ── 10. Timeline events ───────────────────────────────────────────────────
        created_at = patient_info.get("created_at") if patient_info else None
        created_at_date = self._parse_created_at(created_at)
        timeline = self._build_timeline(
            created_at_date, weekly_dates, tir_values, medications, weight_values
        )

        # ── 11. Weekly change description ─────────────────────────────────────────
        weekly_change_description = self._build_change_description(tir_values, avg_values, weight_values)

        # ── 12. Assemble response ─────────────────────────────────────────────────
        protein_current = next((v for v in reversed(protein_values) if v is not None), None)
        tir_current = next((v for v in reversed(tir_values) if v is not None), None)
        dawn_current = next((v for v in reversed(dawn_values) if v is not None), None)

        return {
            "user": {
                "name": name,
                "program_day": program_day,
                "phase": phase,
                "phase_description": phase_description,
            },
            "dates": weekly_dates,
            "weekly_change_description": weekly_change_description,
            "glucose_dynamics": {
                "hba1c": self._metric_block("HbA1c", "%", hba1c_values, "Estimated 3-month average blood glucose. Target < 6.5% for remission."),
                "tir": self._metric_block("Time in Range", "%", tir_values, "% of CGM readings between 70–180 mg/dL. Target ≥ 70% for good control."),
                "avg_glucose": self._metric_block("Average Glucose", "mg/dL", avg_values, "Mean CGM reading over the week. Reflects overall glycemic load."),
                "fasting_glucose": self._metric_block("Fasting Glucose", "mg/dL", fasting_values, "Morning glucose before first meal (5–9 am). Target < 100 mg/dL for normalization."),
                "cv": self._metric_block("CV%", "%", cv_values, "Coefficient of variation — glucose variability. Target < 36% for stable control."),
                "dawn_effect": self._metric_block("Dawn Effect", "mg/dL", dawn_values, "Morning glucose rise (3am→7am). Driven by cortisol. Target < 20 mg/dL."),
            },
            "body_composition": {
                "weight": self._metric_block("Weight", "kg", weight_values, "Total body weight. Gradual loss driven by caloric deficit and fat mobilization."),
                "visceral_fat": self._metric_block("Visceral Fat", "cm²", vfa_values, "Intra-abdominal fat area (VFA). Most critical metabolic marker. Target < 100 cm²."),
                "muscle_mass": self._metric_block("Muscle Mass", "kg", [None] * 7, "Lean muscle tissue. DEXA scan required for accurate measurement."),
            },
            "metabolic_fuel": {
                "calories": self._metric_block("Daily Calories", "kcal", calorie_values, "Average daily caloric intake. Protocol target: 400–600 kcal below TDEE."),
                "protein": self._metric_block("Protein", "g/day", protein_values, "Daily protein intake. Target ≥ 1.2g/kg body weight to preserve muscle."),
                "ketones": self._metric_block("Ketones", "mmol/L", [None] * 7, "Blood ketone level. 0.5–3.0 mmol/L indicates nutritional ketosis."),
                "cumulative_deficit": self._metric_block("Cumulative Deficit", "kcal", deficit_values, "Total caloric deficit since program start. ~7700 kcal ≈ 1 kg of fat lost."),
            },
            "medications": medications,
            "next_steps": self._build_next_steps(tir_current, dawn_current, protein_current, weight_values, program_day),
            "timeline": timeline,
            "reversal_score": reversal_score,
        }

    def _enumerate_days(self, weekly_dates: List[str], today: date) -> List[int]:
        """Enumerate all days in 7-week window as YYYYMMDD integers."""
        all_days = []
        for i in range(7):
            ws = date.fromisoformat(weekly_dates[i])
            we = date.fromisoformat(weekly_dates[i + 1]) if i < 6 else today + timedelta(days=1)
            current_day = ws
            while current_day < we:
                all_days.append(int(current_day.strftime("%Y%m%d")))
                current_day += timedelta(days=1)
        return all_days

    def _aggregate_nutrition(self, nutrition_rows: List[Dict]) -> Dict[str, Dict[str, float]]:
        """Build date → {calories, protein} lookup from nutrition rows."""
        nutrition_by_date: Dict[str, Dict[str, float]] = {}
        for row in nutrition_rows:
            day_str = row.get("date", "")
            if not day_str:
                continue
            if day_str not in nutrition_by_date:
                nutrition_by_date[day_str] = {}
            for meal in row.get("meals", []):
                for nutrient in meal.get("nutrients", []):
                    key = nutrient.get("nutrient", "").lower()
                    val = nutrient.get("value", 0) or 0
                    if "calori" in key or key == "energy":
                        nutrition_by_date[day_str]["calories"] = nutrition_by_date[day_str].get("calories", 0) + val
                    elif "protein" in key:
                        nutrition_by_date[day_str]["protein"] = nutrition_by_date[day_str].get("protein", 0) + val
        return nutrition_by_date

    def _compute_cgm_metrics(
        self,
        all_readings: List[Dict],
        weekly_dates: List[str],
        end_str: str
    ) -> tuple:
        """Compute 7-week CGM metrics: TIR, avg, CV, HbA1c, fasting, dawn effect."""
        tir_values, avg_values, cv_values, hba1c_values = [], [], [], []
        fasting_values, dawn_values = [], []

        for i in range(7):
            ws = weekly_dates[i]
            we = weekly_dates[i + 1] if i < 6 else end_str
            week_rdgs = self._slice_week(all_readings, ws, we)

            if not week_rdgs:
                for lst in [tir_values, avg_values, cv_values, hba1c_values, fasting_values, dawn_values]:
                    lst.append(None)
                continue

            tir_data = calculate_time_in_range(week_rdgs)
            avg_cv_data = calculate_average_and_cv(week_rdgs)

            tir_values.append(round(tir_data["overall"]["tir"], 1))
            mean_g = avg_cv_data["overall"]["mean"]
            avg_values.append(round(mean_g, 1))
            cv_values.append(round(avg_cv_data["overall"]["cv"], 1))
            hba1c_values.append(round((mean_g + 46.7) / 28.7, 1))

            # Fasting: 5am–9am
            fasting_rdgs = [r for r in week_rdgs if 5 <= self._ist_hour(r["timestamp"]) < 9]
            fasting_values.append(
                round(sum(r["value"] for r in fasting_rdgs) / len(fasting_rdgs), 1)
                if fasting_rdgs else None
            )

            # Dawn effect: 3am vs 7am
            rdgs_3am = [r for r in week_rdgs if self._ist_hour(r["timestamp"]) == 3]
            rdgs_7am = [r for r in week_rdgs if self._ist_hour(r["timestamp"]) == 7]
            if rdgs_3am and rdgs_7am:
                avg3 = sum(r["value"] for r in rdgs_3am) / len(rdgs_3am)
                avg7 = sum(r["value"] for r in rdgs_7am) / len(rdgs_7am)
                dawn_values.append(round(avg7 - avg3, 1))
            else:
                dawn_values.append(None)

        return tir_values, avg_values, cv_values, hba1c_values, fasting_values, dawn_values

    def _compute_body_metrics(self, body_metrics_list: List[Dict], weekly_dates: List[str]) -> tuple:
        """Lookup latest weight and VFA for each week."""
        sorted_bm = sorted(body_metrics_list, key=lambda r: str(r.get("measured_date", "")))
        weight_values, vfa_values = [], []

        for ws in weekly_dates:
            bm = self._latest_bm_before(sorted_bm, ws)
            weight_values.append(float(bm["weight"]) if bm and bm.get("weight") is not None else None)
            vfa_values.append(float(bm["vfa_cm2"]) if bm and bm.get("vfa_cm2") is not None else None)

        return weight_values, vfa_values

    def _estimate_tdee(self, weight_values: List[Optional[float]]) -> float:
        """Estimate TDEE from latest weight."""
        weight_latest = next((v for v in reversed(weight_values) if v is not None), None)
        if weight_latest:
            return round(weight_latest * 22)
        return 2000.0

    def _compute_nutrition_metrics(
        self,
        nutrition_by_date: Dict[str, Dict[str, float]],
        weekly_dates: List[str],
        today: date
    ) -> tuple:
        """Aggregate calories and protein per week."""
        calorie_values, protein_values = [], []

        for i in range(7):
            ws = date.fromisoformat(weekly_dates[i])
            we = date.fromisoformat(weekly_dates[i + 1]) if i < 6 else today + timedelta(days=1)
            daily_cals, daily_prot = [], []
            current_day = ws
            while current_day < we:
                day_str = current_day.isoformat()
                if day_str in nutrition_by_date:
                    nd = nutrition_by_date[day_str]
                    if "calories" in nd:
                        daily_cals.append(nd["calories"])
                    if "protein" in nd:
                        daily_prot.append(nd["protein"])
                current_day += timedelta(days=1)
            calorie_values.append(round(sum(daily_cals) / len(daily_cals), 1) if daily_cals else None)
            protein_values.append(round(sum(daily_prot) / len(daily_prot), 1) if daily_prot else None)

        return calorie_values, protein_values

    def _compute_deficit(self, calorie_values: List[Optional[float]], estimated_tdee: float) -> List[Optional[float]]:
        """Compute cumulative deficit."""
        deficit_values = []
        cumulative = 0.0
        has_any_deficit = False

        for cal in calorie_values:
            if cal is not None:
                cumulative += (estimated_tdee - cal) * 7
                deficit_values.append(round(cumulative))
                has_any_deficit = True
            else:
                deficit_values.append(None)

        if not has_any_deficit:
            deficit_values = [None] * 7

        return deficit_values

    def _compute_user_phase(self, patient_info: Optional[Dict], today: date) -> tuple:
        """Determine user name and program phase."""
        pi = patient_info or {}
        name = pi.get("display_name") or "Patient"
        created_at_date = self._parse_created_at(pi.get("created_at"))

        if created_at_date:
            program_day = (today - created_at_date).days + 1
        else:
            program_day = None

        if program_day is None:
            phase, phase_description = "Active", "Personalized metabolic health program in progress."
        elif program_day <= 30:
            phase = "Onboarding"
            phase_description = "Baseline calibration and CGM setup. Establishing dietary and metabolic baselines."
        elif program_day <= 90:
            phase = "Intensive"
            phase_description = "High-compliance caloric deficit with CGM-guided meal timing. Target: visceral fat reduction and HbA1c normalization."
        else:
            phase = "Maintenance"
            phase_description = "Sustaining metabolic gains. Protocol transitions to long-term lifestyle integration."

        return name, program_day, phase, phase_description

    def _compute_medications(self, medications_list: List[Dict]) -> List[Dict]:
        """Analyze medication changes."""
        med_groups: Dict[str, List[Dict]] = defaultdict(list)
        for m in medications_list:
            med_name = m.get("medication_name") or "Unknown"
            med_groups[med_name].append(m)

        medications = []
        for med_name, entries in med_groups.items():
            entries_sorted = sorted(entries, key=lambda e: str(e.get("start_date") or ""))
            baseline_entry = entries_sorted[0]
            current_entry = entries_sorted[-1]
            baseline_dose = str(baseline_entry.get("dosage") or "unknown")
            current_dose = str(current_entry.get("dosage") or "unknown")

            b_mg = self._parse_mg(baseline_dose)
            c_mg = self._parse_mg(current_dose)
            if b_mg and c_mg and b_mg > 0:
                reduction_pct = round(((b_mg - c_mg) / b_mg) * 100)
            else:
                reduction_pct = 0

            if reduction_pct > 0:
                status = "reduced"
            elif reduction_pct < 0:
                status = "increased"
            else:
                status = "stable"

            medications.append({
                "name": med_name,
                "baseline_dose": baseline_dose,
                "current_dose": current_dose,
                "reduction_percent": max(0, reduction_pct),
                "status": status,
            })

        return medications

    def _compute_reversal_score(
        self,
        tir_values: List[Optional[float]],
        hba1c_values: List[Optional[float]],
        cv_values: List[Optional[float]],
        fasting_values: List[Optional[float]],
        medications: List[Dict]
    ) -> Dict:
        """Compute reversal score from metrics."""
        tir_current = next((v for v in reversed(tir_values) if v is not None), None)
        hba1c_current = next((v for v in reversed(hba1c_values) if v is not None), None)
        cv_current = next((v for v in reversed(cv_values) if v is not None), None)
        fasting_current = next((v for v in reversed(fasting_values) if v is not None), None)

        try:
            scoring_policy = {
                "metrics": {
                    "tir_pct":   {"direction": "up",   "weight": 0.35, "scale": "abs1"},
                    "hba1c_pct": {"direction": "down", "weight": 0.25, "scale": "abs1"},
                    "cv_pct":    {"direction": "down", "weight": 0.15, "scale": "abs1"},
                    "fbg_mgdl":  {"direction": "down", "weight": 0.25, "scale": "abs1"},
                },
                "aggregation": {"clip": 6.0},
            }
            now_values = {
                "tir_pct":   tir_current,
                "hba1c_pct": hba1c_current,
                "cv_pct":    cv_current,
                "fbg_mgdl":  fasting_current,
            }
            interim = {"targets": {
                "tir_pct":   {"lo": 70},
                "hba1c_pct": {"hi": 7.0},
                "cv_pct":    {"hi": 33},
                "fbg_mgdl":  {"hi": 130},
            }}
            final = {"targets": {
                "tir_pct":   {"lo": 85},
                "hba1c_pct": {"hi": 6.5},
                "cv_pct":    {"hi": 26},
                "fbg_mgdl":  {"hi": 100},
            }}
            scores = compute_scores(
                now={"values": now_values},
                interim=interim,
                final=final,
                prp={},
                scoring_policy=scoring_policy,
            )
            overall_score = min(100, max(0, round(scores["overall"])))
        except Exception:
            overall_score = 0

        glycemic_max, wl_max, med_max, cgm_max = 40, 30, 15, 15
        glycemic_score = round(overall_score * 0.40)
        wl_score = round(overall_score * 0.30)
        med_score = round(min(med_max, len([m for m in medications if m["status"] in ("reduced",)]) * 5))
        cgm_score = round(overall_score * 0.15)

        if overall_score >= 80:
            band, band_label = "strong", "Strong Progress"
        elif overall_score >= 50:
            band, band_label = "moderate", "Moderate Progress"
        elif overall_score >= 25:
            band, band_label = "progressing", "Progressing"
        else:
            band, band_label = "early", "Early Progress"

        return {
            "total": overall_score,
            "glycemic":    {"score": glycemic_score, "max": glycemic_max},
            "weight_loss": {"score": wl_score,       "max": wl_max},
            "medication":  {"score": med_score,      "max": med_max},
            "cgm_quality": {"score": cgm_score,      "max": cgm_max},
            "band": band,
            "band_label": band_label,
        }

    def _build_timeline(
        self,
        created_at_date: Optional[date],
        weekly_dates: List[str],
        tir_values: List[Optional[float]],
        medications: List[Dict],
        weight_values: List[Optional[float]]
    ) -> List[Dict]:
        """Build milestone timeline."""
        timeline = []

        if created_at_date:
            timeline.append({
                "date": created_at_date.isoformat(),
                "type": "milestone",
                "description": "Program started",
            })

        for i, tir_val in enumerate(tir_values):
            if tir_val is not None and tir_val >= 70:
                timeline.append({
                    "date": weekly_dates[i],
                    "type": "biomarker",
                    "description": f"Time in Range reached {tir_val:.0f}% — on track for glycemic control target.",
                })
                break

        for m in medications:
            if m["status"] == "reduced":
                timeline.append({
                    "date": weekly_dates[-1],
                    "type": "medication_change",
                    "description": f"{m['name']} reduced from {m['baseline_dose']} to {m['current_dose']} ({m['reduction_percent']}% reduction).",
                })

        w_first = next((v for v in weight_values if v is not None), None)
        w_last = next((v for v in reversed(weight_values) if v is not None), None)
        if w_first and w_last and (w_first - w_last) >= 3:
            timeline.append({
                "date": weekly_dates[-1],
                "type": "milestone",
                "description": f"Lost {round(w_first - w_last, 1)} kg since program start — significant metabolic improvement.",
            })

        timeline.sort(key=lambda e: e["date"])
        return timeline

    def _build_change_description(
        self,
        tir_values: List[Optional[float]],
        avg_values: List[Optional[float]],
        weight_values: List[Optional[float]]
    ) -> str:
        """Describe week-over-week changes."""
        tir_delta = tir_values[-1] - tir_values[-2] if (
            len(tir_values) >= 2 and tir_values[-1] is not None and tir_values[-2] is not None
        ) else None
        avg_delta = avg_values[-1] - avg_values[-2] if (
            len(avg_values) >= 2 and avg_values[-1] is not None and avg_values[-2] is not None
        ) else None
        weight_delta = weight_values[-1] - weight_values[-2] if (
            len(weight_values) >= 2 and weight_values[-1] is not None and weight_values[-2] is not None
        ) else None

        parts = []
        if tir_delta is not None:
            direction = "↑" if tir_delta > 0 else "↓"
            parts.append(f"TIR {direction} {abs(tir_delta):.1f}%")
        if avg_delta is not None:
            direction = "↓" if avg_delta < 0 else "↑"
            parts.append(f"Avg {direction} {abs(avg_delta):.1f} mg/dL")
        if weight_delta is not None:
            direction = "↓" if weight_delta < 0 else "↑"
            parts.append(f"Weight {direction} {abs(weight_delta):.1f} kg")

        return " • ".join(parts) if parts else "Stable metrics"

    def _build_next_steps(
        self,
        tir_current: Optional[float],
        dawn_current: Optional[float],
        protein_current: Optional[float],
        weight_values: List[Optional[float]],
        program_day: Optional[int]
    ) -> List[Dict]:
        """Generate actionable next steps as {urgency, action} objects."""
        steps = []

        if tir_current and tir_current < 70:
            steps.append({"urgency": "high", "action": "Increase CGM-guided meal timing adherence to reach 70% TIR target."})
        elif tir_current and tir_current >= 70:
            steps.append({"urgency": "low", "action": "Maintain TIR ≥ 70% while exploring carb cycling."})

        if dawn_current and dawn_current > 20:
            steps.append({"urgency": "medium", "action": "Consider evening medication timing adjustment to reduce dawn effect."})

        if protein_current and protein_current < 100:
            steps.append({"urgency": "medium", "action": "Increase daily protein intake to ≥ 100g to preserve muscle during deficit."})

        w_latest = next((v for v in reversed(weight_values) if v is not None), None)
        if w_latest and w_latest > 100:
            steps.append({"urgency": "low", "action": "Continue caloric deficit strategy — on track for visceral fat reduction."})

        if program_day and program_day <= 30:
            steps.append({"urgency": "high", "action": "Complete all onboarding assessments and establish baseline CGM patterns."})
        elif program_day and program_day <= 90:
            steps.append({"urgency": "medium", "action": "Maintain high protocol adherence — intensive phase targets HbA1c normalization."})

        return steps if steps else [{"urgency": "low", "action": "Continue current protocol with regular monitoring."}]

    # ── Helper methods ────────────────────────────────────────────────────────────

    def _slice_week(self, readings: List[Dict], start_str: str, end_str: str) -> List[Dict]:
        """Slice readings by ISO date range."""
        return [
            r for r in readings
            if start_str <= r.get("timestamp", "")[:10] < end_str
        ]

    def _ist_hour(self, timestamp: str) -> int:
        """Extract hour from ISO timestamp, converted to IST (UTC+5:30)."""
        try:
            from zoneinfo import ZoneInfo
            dt = datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
            ist_dt = dt.astimezone(ZoneInfo("Asia/Kolkata"))
            return ist_dt.hour
        except Exception:
            return 0

    def _latest_bm_before(self, sorted_bm: List[Dict], date_str: str) -> Optional[Dict]:
        """Find latest body metric measurement on or before date."""
        for bm in reversed(sorted_bm):
            if str(bm.get("measured_date", ""))[:10] <= date_str:
                return bm
        return None

    def _parse_mg(self, dose_str: str) -> Optional[float]:
        """Extract numeric mg value from dose string."""
        import re
        match = re.search(r'(\d+(?:\.\d+)?)\s*mg', dose_str, re.IGNORECASE)
        return float(match.group(1)) if match else None

    def _parse_created_at(self, created_at: Any) -> Optional[date]:
        """Parse created_at to date object."""
        if not created_at:
            return None
        if hasattr(created_at, "date"):
            return created_at.date()
        try:
            return datetime.fromisoformat(str(created_at)).date()
        except Exception:
            return None

    def _metric_block(self, label: str, unit: str, values: List[Optional[float]], explanation: str) -> Dict:
        """Build metric block for response."""
        non_null = [v for v in values if v is not None]
        current = non_null[-1] if non_null else 0
        weekly_delta = round(non_null[-1] - non_null[-2], 2) if len(non_null) >= 2 else 0

        if weekly_delta > 0:
            trend = "up"
        elif weekly_delta < 0:
            trend = "down"
        else:
            trend = "stable"

        return {
            "label": label,
            "unit": unit,
            "current": current,
            "weekly_delta": weekly_delta,
            "trend": trend,
            "values": [v if v is not None else 0 for v in values],
            "explanation": explanation,
        }
