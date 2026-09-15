from __future__ import annotations

import asyncio
import logging
import math
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import google.generativeai as genai
from openai import AsyncOpenAI

from ..repositories import DashboardRepository, HealthRepository, NutritionRepository
from ..schemas.voicegluco import (
    VoiceGlucoChatRequest,
    VoiceGlucoChatResponse,
    VoiceGlucoDataQuality,
    VoiceGlucoDataWindow,
    VoiceGlucoWidgetSpec,
)
from ..settings import settings

logger = logging.getLogger(__name__)


IntentHandler = Callable[["VoiceGlucoService", VoiceGlucoChatRequest, str, VoiceGlucoDataWindow, dict[str, str]], Any]


INTENT_ROUTES: list[dict[str, Any]] = [
    {"intent": "emergency_safety", "widgetId": "W29", "metric": "none", "handler": "safety_response", "keys": ["chest pain", "dizzy", "faint", "shaky", "55", "300", "emergency"]},
    {"intent": "book_appointment", "widgetId": "W31", "metric": "action", "handler": "appointment", "keys": ["appointment", "book", "doctor", "dr sharma", "diabetologist", "schedule"]},
    {"intent": "reorder_supplies", "widgetId": "W32", "metric": "action", "handler": "reorder", "keys": ["reorder", "running out", "refill", "supplies", "sensor refill", "buy new cgm"]},
    {"intent": "hba1c", "widgetId": "W25", "metric": "glucose", "handler": "glucose_summary", "keys": ["hba1c", "a1c", "estimated hba1c"]},
    {"intent": "time_in_range", "widgetId": "W02", "metric": "glucose", "handler": "glucose_summary", "keys": ["time in range", "tir", "target range", "percent am i in range", "above range", "below range"]},
    {"intent": "glucose_variability", "widgetId": "W04", "metric": "glucose", "handler": "glucose_summary", "keys": ["variability", "stable"]},
    {"intent": "fasting_glucose", "widgetId": "W06", "metric": "glucose", "handler": "glucose_summary", "keys": ["fasting", "morning sugar"]},
    {"intent": "post_meal_spike", "widgetId": "W03", "metric": "glucose", "handler": "glucose_summary", "keys": ["after dinner", "after breakfast", "after lunch", "post meal", "post-meal"]},
    {"intent": "hrv", "widgetId": "W07", "metric": "hrv", "handler": "hrv_summary", "keys": ["hrv", "heart rate variability", "recovery"]},
    {"intent": "resting_heart_rate", "widgetId": "W08", "metric": "heart_rate", "handler": "heart_rate_summary", "keys": ["resting heart rate", "heart rate"]},
    {"intent": "blood_pressure", "widgetId": "W09", "metric": "blood_pressure", "handler": "blood_pressure_summary", "keys": ["blood pressure", "bp"]},
    {"intent": "spo2", "widgetId": "W11", "metric": "spo2", "handler": "spo2_summary", "keys": ["spo2", "oxygen"]},
    {"intent": "temperature", "widgetId": "W12", "metric": "temperature", "handler": "temperature_summary", "keys": ["temperature", "skin temp"]},
    {"intent": "sleep_glucose", "widgetId": "W14", "metric": "sleep", "handler": "sleep_glucose_summary", "keys": ["sleep affect", "sleep glucose", "bad sleep"]},
    {"intent": "sleep", "widgetId": "W13", "metric": "sleep", "handler": "sleep_summary", "keys": ["sleep"]},
    {"intent": "goal_editor", "widgetId": "W35", "metric": "action", "handler": "unsupported_widget", "keys": ["goal", "target", "set a new", "change my"]},
    {"intent": "steps", "widgetId": "W17", "metric": "steps", "handler": "steps_summary", "keys": ["steps", "step goal", "activity ring"]},
    {"intent": "exercise", "widgetId": "W19", "metric": "steps", "handler": "unsupported_widget", "keys": ["exercise", "walking", "activity", "workout"]},
    {"intent": "meal_impact", "widgetId": "W20", "metric": "nutrition", "handler": "meal_impact", "keys": ["meal", "food", "nutrition", "carb", "spike", "rice", "pizza", "eat", "lunch", "dinner", "breakfast"]},
    {"intent": "remission", "widgetId": "W24", "metric": "glucose", "handler": "unsupported_widget", "keys": ["remission", "reverse diabetes", "reversal"]},
    {"intent": "risk", "widgetId": "W27", "metric": "glucose", "handler": "unsupported_widget", "keys": ["risk", "complication", "risk flags"]},
    {"intent": "medication_response", "widgetId": "W28", "metric": "glucose", "handler": "unsupported_widget", "keys": ["metformin", "medication working", "medicine working", "dose", "stop metformin"]},
    {"intent": "clinician_alert", "widgetId": "W33", "metric": "action", "handler": "unsupported_widget", "keys": ["alert my clinician", "alert clinician", "tell my care team", "care team"]},
    {"intent": "clinical_report", "widgetId": "W29", "metric": "glucose", "handler": "unsupported_widget", "keys": ["clinical report", "doctor report", "summary for doctor", "care team", "clinician"]},
    {"intent": "limiting_factors", "widgetId": "W30", "metric": "glucose", "handler": "unsupported_widget", "keys": ["limiting", "slowing progress"]},
    {"intent": "medication_reminder", "widgetId": "W34", "metric": "action", "handler": "unsupported_widget", "keys": ["reminder", "remind me"]},
    {"intent": "glucose", "widgetId": "W01", "metric": "glucose", "handler": "glucose_summary", "keys": ["glucose", "sugar", "cgm", "latest data", "average glucose", "weekly summary", "data from"]},
    {"intent": "unsupported", "widgetId": "W29", "metric": "none", "handler": "unsupported_widget", "keys": []},
]

INTENT_BY_NAME = {route["intent"]: route for route in INTENT_ROUTES}


class VoiceGlucoService:
    def __init__(
        self,
        health_repo: HealthRepository,
        nutrition_repo: NutritionRepository,
        dashboard_repo: DashboardRepository,
    ):
        self.health_repo = health_repo
        self.nutrition_repo = nutrition_repo
        self.dashboard_repo = dashboard_repo

    async def chat(self, request: VoiceGlucoChatRequest) -> VoiceGlucoChatResponse:
        intent = await self._classify(request.message)
        user_id = request.user_id or await self._find_default_user_id()
        window = await self._resolve_window(request, user_id, intent["metric"])
        patient = await self._get_patient(user_id)

        handler = getattr(self, intent["handler"])
        result = await handler(request, user_id, window, intent)
        spoken_answer, llm_used = await self._answer_with_llm(
            request=request,
            intent=intent["intent"],
            patient=patient,
            result=result,
        )

        return VoiceGlucoChatResponse(
            intent=intent["intent"],
            widget_id=result["widgetId"],
            spokenAnswer=spoken_answer,
            dataWindow=window,
            dataQuality=result["dataQuality"],
            widgetSpec=VoiceGlucoWidgetSpec(
                widget_id=result["widgetId"],
                title=result["title"],
                data=result["data"],
            ),
            patient=patient,
            llmUsed=llm_used,
        )

    async def _classify(self, message: str) -> dict[str, str]:
        guardrail_intent = self._classify_guardrail(message)
        if guardrail_intent:
            return guardrail_intent
        llm_intent = await self._classify_with_llm(message)
        if llm_intent:
            return llm_intent
        return self._classify_deterministic(message)

    def _classify_guardrail(self, message: str) -> dict[str, str] | None:
        text = message.lower()
        if any(key in text for key in ["chest pain", "dizzy", "faint", "shaky", "glucose is 55", "sugar is 300"]):
            return self._intent_payload("emergency_safety")
        if any(key in text for key in ["goal", "target", "set a new", "change my"]):
            return self._intent_payload("goal_editor")
        if any(key in text for key in ["alert my clinician", "alert clinician", "tell my care team", "care team"]):
            return self._intent_payload("clinician_alert")
        if "hba1c" in text or "a1c" in text:
            return self._intent_payload("hba1c")
        if "cgm" in text and any(key in text for key in ["reading", "current", "estimated", "glucose"]):
            return self._intent_payload("glucose")
        return None

    def _classify_deterministic(self, message: str) -> dict[str, str]:
        text = message.lower()
        for route in INTENT_ROUTES:
            if route["intent"] == "unsupported":
                continue
            if any(key in text for key in route["keys"]):
                return self._intent_payload(route["intent"])
        return self._intent_payload("unsupported")

    async def _classify_with_llm(self, message: str) -> dict[str, str] | None:
        if not settings.GOOGLE_API_KEY and not settings.OPENAI_API_KEY:
            return None

        system_prompt = (
            "Classify the user's VoiceGluco request. Return only compact JSON with one key: intent. "
            "Choose exactly one allowed intent. Do not answer the user."
        )
        allowed = [
            {
                "intent": route["intent"],
                "widgetId": route["widgetId"],
                "handler": route["handler"],
                "keywords": route["keys"][:4],
            }
            for route in INTENT_ROUTES
        ]
        context = json.dumps({"message": message, "allowed_intents": allowed}, default=str)

        try:
            raw = ""
            if settings.GOOGLE_API_KEY:
                raw = await asyncio.to_thread(self._answer_with_gemini, system_prompt, context)
            elif settings.OPENAI_API_KEY:
                client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
                response = await client.chat.completions.create(
                    model=settings.VOICEGLUCO_OPENAI_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": context},
                    ],
                    temperature=0,
                    max_tokens=60,
                )
                raw = (response.choices[0].message.content or "").strip()
            intent_name = self._parse_intent_name(raw)
            return self._intent_payload(intent_name) if intent_name else None
        except Exception as exc:
            logger.warning("VoiceGluco intent classification failed: %s", exc)
            return None

    def _parse_intent_name(self, raw: str) -> str | None:
        text = (raw or "").strip()
        if text.startswith("```"):
            text = text.strip("`").replace("json\n", "", 1).strip()
        try:
            payload = json.loads(text)
        except Exception:
            payload = {"intent": text.strip().strip('"')}
        intent_name = str(payload.get("intent", "")).strip()
        return intent_name if intent_name in INTENT_BY_NAME else None

    def _intent_payload(self, intent_name: str) -> dict[str, str]:
        route = INTENT_BY_NAME[intent_name]
        return {
            "intent": route["intent"],
            "widgetId": route["widgetId"],
            "metric": route["metric"],
            "handler": route["handler"],
        }

    async def _find_default_user_id(self) -> str:
        cur = await self.health_repo.conn.execute(
            """
            SELECT user_id
            FROM cgm_points
            GROUP BY user_id
            ORDER BY max(ts) DESC
            LIMIT 1
            """
        )
        row = await cur.fetchone()
        return str(row["user_id"]) if row else "132"

    async def _resolve_window(self, request: VoiceGlucoChatRequest, user_id: str, metric: str) -> VoiceGlucoDataWindow:
        if request.dateMode == "manual" and request.startDate and request.endDate:
            return VoiceGlucoDataWindow(
                startDate=request.startDate,
                endDate=request.endDate,
                timezone=request.timezone,
                mode="manual",
            )

        if request.dateMode == "strict":
            today = datetime.now().strftime("%Y-%m-%d")
            return VoiceGlucoDataWindow(startDate=today, endDate=today, timezone=request.timezone, mode="strict")

        if metric in {"none", "action"}:
            today = datetime.now(timezone.utc).date()
            return VoiceGlucoDataWindow(
                startDate=(today - timedelta(days=6)).isoformat(),
                endDate=today.isoformat(),
                timezone=request.timezone,
                mode="auto_latest_not_required",
            )

        latest = await self._latest_timestamp(user_id, metric)
        if latest:
            end_date = latest.date()
            start_date = end_date - timedelta(days=6)
            return VoiceGlucoDataWindow(
                startDate=start_date.isoformat(),
                endDate=end_date.isoformat(),
                timezone=request.timezone,
                mode="auto_latest",
            )

        today = datetime.now(timezone.utc).date()
        return VoiceGlucoDataWindow(
            startDate=(today - timedelta(days=6)).isoformat(),
            endDate=today.isoformat(),
            timezone=request.timezone,
            mode="auto_latest_empty",
        )

    async def _latest_timestamp(self, user_id: str, metric: str) -> Optional[datetime]:
        table_col = {
            "glucose": ("cgm_points", "ts"),
            "heart_rate": ("heart_rate_points", "start_ts"),
            "hrv": ("hrv_sdnn_points", "start_ts"),
            "spo2": ("spo2_points", "start_ts"),
            "blood_pressure": ("bp_points", "start_ts"),
            "steps": ("steps_points", "start_ts"),
            "sleep": ("sleep_segments", "start_ts"),
            "temperature": ("body_temperature_points", "start_ts"),
            "nutrition": ("nutrition_meals", "ts"),
        }.get(metric, ("cgm_points", "ts"))
        table, col = table_col
        cur = await self.health_repo.conn.execute(
            f"SELECT max({col}) AS latest FROM {table} WHERE user_id = %s",
            (user_id,),
        )
        row = await cur.fetchone()
        return row["latest"] if row and row["latest"] else None

    async def _get_patient(self, user_id: str) -> dict[str, Any] | None:
        try:
            row = await self.dashboard_repo.get_patient_info(int(user_id))
        except Exception:
            row = None
        if not row:
            return {"id": user_id}
        return {
            "id": str(row["id"]),
            "name": row.get("display_name") or f"User {user_id}",
            "age": self._age(row.get("dob")),
            "sex": row.get("sex"),
            "timezone": row.get("tz"),
        }

    def _age(self, dob: Any) -> int | None:
        if not dob:
            return None
        try:
            today = datetime.now().date()
            return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        except Exception:
            return None

    async def glucose_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_glucose_readings(
            user_id=user_id,
            start_date=window.startDate,
            end_date=window.endDate,
            limit=10000,
            timezone_str=window.timezone,
        )
        readings = data.get("readings", [])
        if not readings:
            return self._empty_result("W01", "Glucose timeline", "No glucose readings found for this patient and window.")

        values = [float(r["value"]) for r in readings if r.get("value") is not None]
        stats = self._glucose_stats(values)
        widget_id = intent["widgetId"]

        if widget_id == "W02":
            widget_data = {
                "tir": stats["tir"],
                "above": stats["above"],
                "below": stats["below"],
                "vhi": stats["veryHigh"],
                "vlo": stats["veryLow"],
                "target": 70,
            }
            title = "Time in range"
        elif widget_id == "W25":
            widget_data = {
                "estimated": [stats["gmi"]] * 6,
                "labValues": [],
                "months": self._last_six_month_labels(window.endDate),
                "remissionTarget": 6.5,
            }
            title = "Estimated HbA1c trend"
        elif widget_id == "W04":
            widget_data = {
                "CV": stats["cvPct"],
                "SD": round((stats["averageMgDl"] * stats["cvPct"] / 100) / 18.0182, 1),
                "MAGE": round((stats["averageMgDl"] * stats["cvPct"] / 100 * 2) / 18.0182, 1),
                "GMI": stats["gmi"],
                "HbA1c": stats["gmi"],
                "trend": 0,
            }
            title = "Glucose variability"
        elif widget_id == "W06":
            widget_data = {
                "readings": [round(float(r["value"]) / 18.0182, 1) for r in self._sample(readings, 30)],
                "target": 5.6,
                "threshold": 7.0,
            }
            title = "Fasting glucose trend"
        elif widget_id == "W03":
            sampled = [round(float(r["value"]) / 18.0182, 1) for r in self._sample(readings, 24)]
            widget_data = {
                "meal": "Selected meal window",
                "carbs": 0,
                "GI": 0,
                "before": sampled[0] if sampled else round(stats["averageMgDl"] / 18.0182, 1),
                "peak": max(sampled) if sampled else round(stats["latestMgDl"] / 18.0182, 1),
                "peakMin": sampled.index(max(sampled)) * 5 if sampled else 0,
                "returnMin": 0,
                "readings": sampled,
            }
            title = "Post-meal spike"
        else:
            sampled = self._sample(readings, 48)
            widget_data = {
                "readings": [round(float(r["value"]) / 18.0182, 1) for r in sampled],
                "targetLow": 3.9,
                "targetHigh": 10.0,
                "meals": [],
            }
            title = "Glucose timeline"

        return {
            "widgetId": widget_id,
            "title": title,
            "data": {**widget_data, "summary": stats},
            "dataQuality": VoiceGlucoDataQuality(
                status="ok",
                message=f"Using {len(readings)} real CGM readings.",
                readingCount=len(readings),
            ),
            "fallbackAnswer": self._glucose_fallback(widget_id, stats),
            "context": {"glucose": stats, "readingCount": len(readings)},
        }

    async def hrv_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_hrv_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        readings = data.get("readings", [])
        values = [float(r["value"]) for r in readings if r.get("value") is not None]
        if not values:
            return self._empty_result("W07", "HRV dashboard", "No HRV readings found for this patient and window.")
        series = self._last_n(values, 7)
        baseline = round(sum(values) / len(values))
        latest = round(series[-1])
        recovery = max(0, min(100, round((latest / baseline) * 75))) if baseline else 50
        stress = round(max(1.0, 6.0 - latest / 15), 1)
        return {
            "widgetId": "W07",
            "title": "HRV dashboard",
            "data": {"RMSSD": series, "baseline": baseline, "recovery": recovery, "stress": stress},
            "dataQuality": VoiceGlucoDataQuality(status="ok", message=f"Using {len(readings)} real HRV readings.", readingCount=len(readings)),
            "fallbackAnswer": f"Latest HRV is {latest} ms against a {baseline} ms baseline.",
            "context": {"latestHrvMs": latest, "baselineMs": baseline, "recovery": recovery},
        }

    async def sleep_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_sleep_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        if not data.get("readings"):
            return self._empty_result("W13", "Sleep architecture", "No sleep readings found for this patient and window.")
        breakdown = data["summary"]["sleep_breakdown"]
        total_hours = data["summary"]["total_sleep_hours"]
        total_minutes = max(1, round(total_hours * 60))
        deep = round((breakdown["deep_hours"] / total_hours) * 100) if total_hours else 0
        rem = round((breakdown["rem_hours"] / total_hours) * 100) if total_hours else 0
        light = round((breakdown["light_hours"] / total_hours) * 100) if total_hours else 0
        awake = round((breakdown["awake_hours"] / total_hours) * 100) if total_hours else 0
        score = max(0, min(100, round(65 + (total_hours - 6) * 8 + (deep - 15))))
        return {
            "widgetId": "W13",
            "title": "Sleep architecture",
            "data": {
                "total": total_minutes,
                "deep": deep,
                "rem": rem,
                "light": light,
                "awake": awake,
                "score": score,
                "stages": [{"t": "deep", "m": round(breakdown["deep_hours"] * 60)}, {"t": "rem", "m": round(breakdown["rem_hours"] * 60)}, {"t": "light", "m": round(breakdown["light_hours"] * 60)}, {"t": "wake", "m": round(breakdown["awake_hours"] * 60)}],
            },
            "dataQuality": VoiceGlucoDataQuality(status="ok", message="Using real sleep segment data.", readingCount=data["count"]),
            "fallbackAnswer": f"Total sleep was {total_hours:.1f} hours, with {deep}% deep sleep and {rem}% REM.",
            "context": {"totalSleepHours": total_hours, "deepPct": deep, "remPct": rem, "sleepScore": score},
        }

    async def sleep_glucose_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        sleep = await self.sleep_summary(request, user_id, window, intent)
        glucose = await self.health_repo.get_glucose_readings(user_id, window.startDate, window.endDate, 10000, window.timezone)
        readings = glucose.get("readings", [])
        if sleep["dataQuality"].status == "empty" or not readings:
            return self._empty_result("W14", "Sleep x glucose correlation", "Sleep or glucose data is missing for this patient and window.")
        avg_glucose = sum(float(r["value"]) for r in readings) / len(readings)
        sleep_score = sleep["data"].get("score", 70)
        return {
            "widgetId": "W14",
            "title": "Sleep x glucose correlation",
            "data": {
                "sleep": [sleep_score],
                "glucose": [round(avg_glucose / 18.0182, 1)],
                "r2": 0.0,
                "p": 1.0,
            },
            "dataQuality": VoiceGlucoDataQuality(status="partial", message="Real sleep and glucose data found, but correlation needs more aligned nights.", readingCount=len(readings)),
            "fallbackAnswer": "I found both sleep and glucose data, but not enough aligned nights to calculate a reliable correlation yet.",
            "context": {"sleepScore": sleep_score, "averageGlucoseMgDl": round(avg_glucose, 1)},
        }

    async def meal_impact(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        days = self._days(window.startDate, window.endDate)
        meals_by_day = await self.nutrition_repo.get_meals_for_days(user_id, days)
        meals = [meal for day_meals in meals_by_day.values() for meal in day_meals]
        if not meals:
            return self._empty_result("W20", "Meal glucose impact", "No meal records found for this patient and window.")
        rows = []
        for meal in meals[:8]:
            name = meal.get("tag") or meal.get("note") or meal.get("meal_id")
            carbs = float(meal.get("carbs_g") or 0)
            rows.append({"n": str(name), "s": round(min(5, carbs / 30), 1), "f": 1, "gi": None})
        return {
            "widgetId": "W20",
            "title": "Meal glucose impact",
            "data": {"meals": rows},
            "dataQuality": VoiceGlucoDataQuality(status="partial", message="Using real meal nutrition. Glucose spike attribution is estimated from carbs until meal-to-CGM alignment is added.", readingCount=len(meals)),
            "fallbackAnswer": f"I found {len(meals)} meal records. Meal impact is estimated from logged carbohydrates for now.",
            "context": {"mealCount": len(meals), "meals": rows[:5]},
        }

    async def appointment(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        return {
            "widgetId": "W31",
            "title": "Book appointment",
            "data": {
                "doc": "Dr. Kavya Sharma",
                "specialty": "Diabetology",
                "slots": [{"d": "Next Mon", "t": "9:30 AM"}, {"d": "Next Wed", "t": "2:30 PM"}, {"d": "Next Thu", "t": "10:00 AM"}],
                "notes": "This is a confirmation UI only. Booking API execution is not enabled in VoiceGluco yet.",
            },
            "dataQuality": VoiceGlucoDataQuality(status="partial", message="Appointment widget is connected to UI only in this phase.", readingCount=0),
            "fallbackAnswer": "I opened the appointment widget with sample slots. Real booking can be wired as the next action step.",
            "context": {"action": "appointment_ui_only"},
        }

    async def reorder(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        return {
            "widgetId": "W32",
            "title": "Reorder CGM sensors",
            "data": {"item": "Freestyle Libre 3 (14-day)", "stock": 2, "days": 14, "qty": 3, "total": 8400, "supplier": "Apollo Pharmacy", "delivery": "2-3 business days"},
            "dataQuality": VoiceGlucoDataQuality(status="partial", message="Supply reorder widget is connected to UI only in this phase.", readingCount=0),
            "fallbackAnswer": "I opened the CGM reorder widget. Real pharmacy ordering is not enabled yet.",
            "context": {"action": "reorder_ui_only"},
        }

    async def heart_rate_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_heart_rate_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        values = [float(r["value"]) for r in data.get("readings", []) if r.get("value") is not None]
        if not values:
            return self._empty_result("W08", "Resting heart rate", "No heart-rate readings found for this patient and window.")
        readings = self._last_n(values, 30)
        latest = round(readings[-1])
        avg = round(sum(values) / len(values))
        return {
            "widgetId": "W08",
            "title": "Resting heart rate",
            "data": {"readings": readings, "baseline": avg, "fitnessTarget": 60},
            "dataQuality": VoiceGlucoDataQuality(status="ok", message=f"Using {len(values)} real heart-rate readings.", readingCount=len(values)),
            "fallbackAnswer": f"Latest heart rate is {latest} bpm, with an average of {avg} bpm in this window.",
            "context": {"latestBpm": latest, "averageBpm": avg, "readingCount": len(values)},
        }

    async def blood_pressure_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_blood_pressure_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        rows = [r for r in data.get("readings", []) if r.get("systolic") is not None and r.get("diastolic") is not None]
        if not rows:
            return self._empty_result("W09", "Blood pressure", "No blood-pressure readings found for this patient and window.")
        sys = self._last_n([float(r["systolic"]) for r in rows], 14)
        dia = self._last_n([float(r["diastolic"]) for r in rows], 14)
        return {
            "widgetId": "W09",
            "title": "Blood pressure",
            "data": {"sys": sys, "dia": dia},
            "dataQuality": VoiceGlucoDataQuality(status="ok", message=f"Using {len(rows)} real blood-pressure readings.", readingCount=len(rows)),
            "fallbackAnswer": f"Latest blood pressure is {round(sys[-1])}/{round(dia[-1])} mmHg.",
            "context": {"latestSystolic": round(sys[-1]), "latestDiastolic": round(dia[-1]), "readingCount": len(rows)},
        }

    async def spo2_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_spo2_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        values = [float(r["value"]) for r in data.get("readings", []) if r.get("value") is not None]
        if not values:
            return self._empty_result("W11", "SpO2 overnight", "No SpO2 readings found for this patient and window.")
        readings = self._last_n(values, 240)
        avg = round(sum(values) / len(values), 1)
        min_value = round(min(values))
        desats = sum(v < 94 for v in values)
        return {
            "widgetId": "W11",
            "title": "SpO2 overnight",
            "data": {"readings": readings, "desatEvents": desats, "minSpO2": min_value, "avgSpO2": avg},
            "dataQuality": VoiceGlucoDataQuality(status="ok", message=f"Using {len(values)} real SpO2 readings.", readingCount=len(values)),
            "fallbackAnswer": f"Average SpO2 is {avg}%, with a minimum of {min_value}%.",
            "context": {"averageSpo2": avg, "minimumSpo2": min_value, "desaturationEvents": desats},
        }

    async def temperature_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_temperature_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        values = [float(r["value"]) for r in data.get("readings", []) if r.get("value") is not None]
        if not values:
            return self._empty_result("W12", "Skin temperature", "No temperature readings found for this patient and window.")
        readings = self._last_n(values, 7)
        latest = round(readings[-1], 1)
        baseline = round(sum(values) / len(values), 1)
        return {
            "widgetId": "W12",
            "title": "Skin temperature",
            "data": {"readings": readings, "baseline": baseline},
            "dataQuality": VoiceGlucoDataQuality(status="ok", message=f"Using {len(values)} real temperature readings.", readingCount=len(values)),
            "fallbackAnswer": f"Latest temperature is {latest}°C against a {baseline}°C baseline.",
            "context": {"latestCelsius": latest, "baselineCelsius": baseline},
        }

    async def steps_summary(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        data = await self.health_repo.get_steps_readings(user_id, window.startDate, window.endDate, 1000, window.timezone)
        values = [int(r["value"]) for r in data.get("readings", []) if r.get("value") is not None]
        if not values:
            return self._empty_result("W17", "Daily activity", "No step readings found for this patient and window.")
        total = sum(values)
        return {
            "widgetId": "W17",
            "title": "Daily activity",
            "data": {"steps": total, "stepT": 10000, "actMin": 0, "actT": 30, "cal": 0, "calT": 500},
            "dataQuality": VoiceGlucoDataQuality(status="ok", message=f"Using {len(values)} real step readings.", readingCount=len(values)),
            "fallbackAnswer": f"Total steps in this window are {total:,}.",
            "context": {"totalSteps": total, "readingCount": len(values)},
        }

    async def safety_response(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        return {
            "widgetId": "W29",
            "title": "Safety guidance",
            "data": self._empty_widget_data("W29"),
            "dataQuality": VoiceGlucoDataQuality(status="partial", message="Safety request detected; no emergency diagnosis is provided.", readingCount=0),
            "fallbackAnswer": "This may be urgent. If you have chest pain, severe symptoms, very low glucose, or feel unsafe, contact emergency services or your clinician now.",
            "context": {"safety": "urgent_symptom_or_glucose_value"},
        }

    async def unsupported_widget(self, request: VoiceGlucoChatRequest, user_id: str, window: VoiceGlucoDataWindow, intent: dict[str, str]) -> dict[str, Any]:
        widget_id = intent["widgetId"]
        title = self._title_for_widget(widget_id)
        message = f"I understood this as {intent['intent'].replace('_', ' ')}, but that data/action is not fully connected in VoiceGluco yet."
        return {
            "widgetId": widget_id,
            "title": title,
            "data": self._empty_widget_data(widget_id),
            "dataQuality": VoiceGlucoDataQuality(status="partial", message=message, readingCount=0),
            "fallbackAnswer": message,
            "context": {"unsupportedIntent": intent["intent"]},
        }

    async def _answer_with_llm(self, request: VoiceGlucoChatRequest, intent: str, patient: dict[str, Any] | None, result: dict[str, Any]) -> tuple[str, bool]:
        system_prompt = (
            "You are VoiceGluco, a warm but concise personal health data assistant. "
            "Answer like you are speaking directly to this person, using their first name only when it feels natural. "
            "Use only the supplied metrics and data quality. Do not diagnose, prescribe, or invent values. "
            "Lead with the user's actual answer, then add one short interpretation when supported by the metrics. "
            "Do not mention internal fields like widget, data window, data quality, intent, backend, readings count, or API. "
            "If data is missing or an action is not connected, say that plainly and suggest the closest next step. "
            "Keep the answer under 45 words."
        )
        context = json.dumps({
            "question": request.message,
            "intent": intent,
            "patient": patient,
            "data_quality": result["dataQuality"].model_dump(),
            "metrics": result.get("context", {}),
        }, default=str)

        if settings.GOOGLE_API_KEY:
            try:
                text = await asyncio.to_thread(self._answer_with_gemini, system_prompt, context)
                if self._is_usable_answer(text, result):
                    return text, True
            except Exception as exc:
                logger.warning("VoiceGluco Gemini answer failed: %s", exc)
                return result["fallbackAnswer"], False

        if settings.OPENAI_API_KEY:
            try:
                client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
                response = await client.chat.completions.create(
                    model=settings.VOICEGLUCO_OPENAI_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": context},
                    ],
                    temperature=0.2,
                    max_tokens=120,
                )
                text = (response.choices[0].message.content or "").strip()
                if self._is_usable_answer(text, result):
                    return text, True
            except Exception as exc:
                logger.warning("VoiceGluco OpenAI answer failed: %s", exc)

        return result["fallbackAnswer"], False

    def _is_usable_answer(self, text: str, result: dict[str, Any]) -> bool:
        clean = (text or "").strip()
        if len(clean) < 18:
            return False
        if clean.lower().endswith((" is", " are", " was", " were", " at", " about", " of")):
            return False
        context = result.get("context", {})
        has_numeric_context = any(isinstance(value, (int, float)) for value in self._flatten_values(context))
        if has_numeric_context and not any(ch.isdigit() for ch in clean):
            return False
        return True

    def _flatten_values(self, value: Any) -> list[Any]:
        if isinstance(value, dict):
            out = []
            for item in value.values():
                out.extend(self._flatten_values(item))
            return out
        if isinstance(value, list):
            out = []
            for item in value:
                out.extend(self._flatten_values(item))
            return out
        return [value]

    def _answer_with_gemini(self, system_prompt: str, context: str) -> str:
        genai.configure(api_key=settings.GOOGLE_API_KEY)
        model = genai.GenerativeModel(
            settings.VOICEGLUCO_GEMINI_MODEL,
            system_instruction=system_prompt,
        )
        response = model.generate_content(
            context,
            generation_config={
                "temperature": 0.2,
                "max_output_tokens": 120,
            },
        )
        return (getattr(response, "text", "") or "").strip()

    def _glucose_stats(self, values: list[float]) -> dict[str, Any]:
        count = len(values)
        mean = sum(values) / count
        sd = math.sqrt(sum((v - mean) ** 2 for v in values) / count) if count else 0
        return {
            "latestMgDl": round(values[-1], 1),
            "averageMgDl": round(mean, 1),
            "cvPct": round((sd / mean) * 100, 1) if mean else 0,
            "tir": round(sum(70 <= v <= 180 for v in values) / count * 100),
            "below": round(sum(v < 70 for v in values) / count * 100),
            "above": round(sum(180 < v <= 250 for v in values) / count * 100),
            "veryLow": round(sum(v < 54 for v in values) / count * 100),
            "veryHigh": round(sum(v > 250 for v in values) / count * 100),
            "gmi": round(3.31 + 0.02392 * mean, 1),
            "count": count,
        }

    def _glucose_fallback(self, widget_id: str, stats: dict[str, Any]) -> str:
        if widget_id == "W02":
            return f"Your time in range is {stats['tir']}%. That is {'on target' if stats['tir'] >= 70 else 'below the usual 70% target'} for this period."
        if widget_id == "W25":
            return f"Your CGM-estimated HbA1c is about {stats['gmi']}%."
        direction = "in range" if 70 <= stats["latestMgDl"] <= 180 else "outside range"
        return f"Your latest glucose is {stats['latestMgDl']} mg/dL, which is {direction}. Your average for this view is {stats['averageMgDl']} mg/dL."

    def _empty_result(self, widget_id: str, title: str, message: str) -> dict[str, Any]:
        return {
            "widgetId": widget_id,
            "title": title,
            "data": self._empty_widget_data(widget_id),
            "dataQuality": VoiceGlucoDataQuality(status="empty", message=message, readingCount=0),
            "fallbackAnswer": message,
            "context": {},
        }

    def _empty_widget_data(self, widget_id: str) -> dict[str, Any]:
        safe_defaults = {
            "W01": {"readings": [], "targetLow": 3.9, "targetHigh": 10.0, "meals": []},
            "W02": {"tir": 0, "above": 0, "below": 0, "vhi": 0, "vlo": 0, "target": 70},
            "W03": {"meal": "No meal selected", "carbs": 0, "GI": 0, "before": 0, "peak": 0, "peakMin": 0, "returnMin": 0, "readings": [0]},
            "W04": {"CV": 0, "SD": 0, "MAGE": 0, "GMI": 0, "HbA1c": 0, "trend": 0},
            "W06": {"readings": [0] * 30, "target": 5.6, "threshold": 7.0},
            "W07": {"RMSSD": [0, 0, 0, 0, 0, 0, 0], "baseline": 0, "recovery": 0, "stress": 0},
            "W08": {"readings": [0] * 30, "baseline": 0, "fitnessTarget": 60},
            "W09": {"sys": [0] * 14, "dia": [0] * 14},
            "W11": {"readings": [0] * 240, "desatEvents": 0, "minSpO2": 0, "avgSpO2": 0},
            "W12": {"readings": [0] * 7, "baseline": 0},
            "W13": {"total": 0, "deep": 0, "rem": 0, "light": 0, "awake": 0, "score": 0, "stages": [{"t": "light", "m": 1}]},
            "W14": {"sleep": [], "glucose": [], "r2": 0, "p": 1},
            "W17": {"steps": 0, "stepT": 10000, "actMin": 0, "actT": 30, "cal": 0, "calT": 500},
            "W19": {"workouts": []},
            "W20": {"meals": []},
            "W24": {"score": 0, "traj": "Not available", "factors": [], "milestone": "Not available"},
            "W25": {"estimated": [0, 0, 0, 0, 0, 0], "labValues": [], "months": self._last_six_month_labels(None), "remissionTarget": 6.5},
            "W27": {"risks": []},
            "W28": {"before": [0] * 30, "after": [0] * 30, "medication": "Not available", "startDate": "Not available", "effectSize": 0, "significance": "Not available"},
            "W29": {"period": "Not available", "metrics": {}, "alerts": [], "recs": []},
            "W30": {"factors": []},
            "W31": {"doc": "Dr. Kavya Sharma", "specialty": "Diabetology", "slots": [], "notes": "No appointment data available."},
            "W32": {"item": "CGM sensors", "stock": 0, "days": 0, "qty": 0, "total": 0, "supplier": "Not selected", "delivery": "Not available"},
            "W33": {"recipient": "Care team", "severity": "Info", "subject": "Not available", "summary": "Clinician alert is not connected yet.", "attachment": "None"},
            "W34": {"medications": []},
            "W35": {"goals": []},
        }
        return safe_defaults.get(widget_id, {})

    def _title_for_widget(self, widget_id: str) -> str:
        titles = {
            "W03": "Post-meal spike",
            "W04": "Glucose variability",
            "W06": "Fasting glucose trend",
            "W08": "Resting heart rate",
            "W09": "Blood pressure",
            "W11": "SpO2 overnight",
            "W12": "Skin temperature",
            "W17": "Daily activity",
            "W19": "Exercise log",
            "W24": "Remission progress score",
            "W27": "Complications risk",
            "W28": "Medication response",
            "W29": "Clinical report card",
            "W30": "Limiting factors",
            "W33": "Clinician alert",
            "W34": "Medication reminders",
            "W35": "Goal editor",
        }
        return titles.get(widget_id, "VoiceGluco")

    def _sample(self, readings: list[dict[str, Any]], target: int) -> list[dict[str, Any]]:
        if len(readings) <= target:
            return readings
        step = len(readings) / target
        return [readings[int(i * step)] for i in range(target)]

    def _last_n(self, values: list[float], n: int) -> list[float]:
        selected = values[-n:]
        if len(selected) < n:
            selected = ([selected[0]] * (n - len(selected))) + selected
        return [round(v, 1) for v in selected]

    def _last_six_month_labels(self, end_date: str | None) -> list[str]:
        base = datetime.fromisoformat(end_date).date() if end_date else datetime.now().date()
        labels = []
        for i in range(5, -1, -1):
            month = base.month - i
            year = base.year
            while month <= 0:
                month += 12
                year -= 1
            labels.append(datetime(year, month, 1).strftime("%b"))
        return labels

    def _days(self, start_date: str | None, end_date: str | None) -> list[int]:
        if not start_date or not end_date:
            today = datetime.now().date()
            start = today - timedelta(days=6)
            end = today
        else:
            start = datetime.fromisoformat(start_date).date()
            end = datetime.fromisoformat(end_date).date()
        days = []
        current = start
        while current <= end:
            days.append(current.year * 10000 + current.month * 100 + current.day)
            current += timedelta(days=1)
        return days
