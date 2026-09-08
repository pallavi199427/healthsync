from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional

from ..exceptions import NotFoundError, ValidationError
from ..repositories.clinical_repo import ClinicalRepository
from ..schemas.clinical import AlertReviewRequest, ProblemReviewRequest


@dataclass(frozen=True)
class ProblemSignal:
    problem_key: str
    problem_name: str
    severity: str
    source: str
    evidence_json: Dict[str, Any]
    status: str = "suspected"


@dataclass(frozen=True)
class AlertSignal:
    alert_type: str
    severity: str
    title: str
    message: str
    evidence_json: Dict[str, Any]


class ClinicalSignalExtractor:
    def __init__(self, repo: ClinicalRepository):
        self.repo = repo

    async def extract_for_user(self, user_id: int) -> Dict[str, Any]:
        report = await self.repo.get_latest_report_json(user_id)
        questionnaire = await self.repo.get_questionnaire_answers(user_id)
        glucose = await self.repo.get_recent_glucose_readings(user_id)
        latest_cgm_ts = await self.repo.get_latest_cgm_timestamp(user_id)

        problems: list[ProblemSignal] = []
        alerts: list[AlertSignal] = []

        if report:
            p, a = self.extract_from_report(report)
            problems.extend(p)
            alerts.extend(a)

        p, a = self.extract_from_questionnaire(questionnaire)
        problems.extend(p)
        alerts.extend(a)

        p, a = self.extract_from_cgm(glucose, latest_cgm_ts)
        problems.extend(p)
        alerts.extend(a)

        saved_problems = []
        saved_alerts = []
        problems_created = problems_updated = alerts_created = alerts_updated = 0

        for signal in self._dedupe_problems(problems):
            row, created = await self.repo.upsert_problem({
                "user_id": user_id,
                "problem_key": signal.problem_key,
                "problem_name": signal.problem_name,
                "status": signal.status,
                "severity": signal.severity,
                "source": signal.source,
                "evidence_json": signal.evidence_json,
            })
            saved_problems.append(row)
            problems_created += 1 if created else 0
            problems_updated += 0 if created else 1

        for signal in self._dedupe_alerts(alerts):
            evidence = signal.evidence_json
            row, created = await self.repo.upsert_alert({
                "user_id": user_id,
                "alert_type": signal.alert_type,
                "severity": signal.severity,
                "title": signal.title,
                "message": signal.message,
                "evidence_json": evidence,
                "evidence_fingerprint": self.evidence_fingerprint(signal.alert_type, evidence),
            })
            saved_alerts.append(row)
            alerts_created += 1 if created else 0
            alerts_updated += 0 if created else 1

        return {
            "user_id": user_id,
            "problems_created": problems_created,
            "problems_updated": problems_updated,
            "alerts_created": alerts_created,
            "alerts_updated": alerts_updated,
            "problems": saved_problems,
            "alerts": saved_alerts,
        }

    async def list_problems(self, user_id: int) -> List[Dict[str, Any]]:
        return await self.repo.list_problems(user_id)

    async def list_alerts(self, user_id: int) -> List[Dict[str, Any]]:
        return await self.repo.list_alerts(user_id)

    async def review_problem(self, problem_id: int, body: ProblemReviewRequest, actor: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        if body.action == "accept":
            fields = {"review_status": "accepted", "status": "active"}
        elif body.action == "dismiss":
            fields = {"review_status": "dismissed"}
        elif body.action == "resolve":
            fields = {"status": "resolved", "review_status": "accepted"}
        elif body.action == "rule_out":
            fields = {"status": "ruled_out", "review_status": "dismissed"}
        else:
            raise ValidationError("Unsupported problem review action")

        fields.update({"reviewed_by": actor, "reviewed_at": now, "review_reason": body.review_reason})
        row = await self.repo.review_problem(problem_id, fields)
        if not row:
            raise NotFoundError("Clinical problem not found", {"problem_id": problem_id})
        return row

    async def review_alert(self, alert_id: int, body: AlertReviewRequest, actor: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        if body.action == "acknowledge":
            fields = {"status": "acknowledged", "acknowledged_at": now}
        elif body.action == "resolve":
            fields = {"status": "resolved", "resolved_at": now}
        elif body.action == "dismiss":
            fields = {"status": "dismissed", "resolved_at": now}
        elif body.action == "assign":
            if not body.assigned_to:
                raise ValidationError("assigned_to is required for assign action")
            fields = {"assigned_to": body.assigned_to}
        else:
            raise ValidationError("Unsupported alert review action")

        if body.action in {"acknowledge", "resolve", "dismiss"} and not body.assigned_to:
            fields["assigned_to"] = actor
        fields.update({"reviewed_by": actor, "reviewed_at": now, "review_reason": body.review_reason})
        row = await self.repo.review_alert(alert_id, fields)
        if not row:
            raise NotFoundError("Clinical alert not found", {"alert_id": alert_id})
        return row

    @classmethod
    def extract_from_report(cls, report: Dict[str, Any]) -> tuple[list[ProblemSignal], list[AlertSignal]]:
        problems: list[ProblemSignal] = []
        alerts: list[AlertSignal] = []
        analysis = report.get("analysis") if isinstance(report.get("analysis"), dict) else {}
        raw_data = analysis.get("rawData") if isinstance(analysis.get("rawData"), dict) else {}
        analysis_input = analysis.get("analysisInput") if isinstance(analysis.get("analysisInput"), dict) else {}

        def marker(name: str) -> Optional[Dict[str, Any]]:
            return cls._find_marker(raw_data, name) or cls._input_marker(analysis_input, name)

        hba1c = marker("HbA1c")
        hba1c_value = cls._num((hba1c or {}).get("value"))
        if hba1c_value is not None and hba1c_value >= 8.0:
            evidence = cls._marker_evidence("HbA1c", hba1c)
            problems.append(ProblemSignal(
                "poor_glycemic_control", "Poor glycemic control", "warning", "report", evidence
            ))
            alerts.append(AlertSignal(
                "poor_glycemic_control", "warning", "High HbA1c",
                f"HbA1c is {hba1c_value:g}%, requiring clinician review.",
                evidence,
            ))

        lipase = marker("LIPASE")
        lipase_value = cls._num((lipase or {}).get("value"))
        if lipase_value is not None and cls._above_range(lipase):
            evidence = cls._marker_evidence("LIPASE", lipase)
            problems.append(ProblemSignal(
                "pancreatic_enzyme_elevation", "Pancreatic enzyme elevation", "urgent", "report", evidence
            ))
            alerts.append(AlertSignal(
                "pancreatic_enzyme_elevation", "urgent", "Elevated lipase",
                f"Lipase is {lipase_value:g}, above the report reference range.",
                evidence,
            ))

        c_peptide = marker("C-PEPTIDE")
        c_peptide_value = cls._num((c_peptide or {}).get("value"))
        if c_peptide_value is not None and cls._below_range(c_peptide):
            evidence = cls._marker_evidence("C-PEPTIDE", c_peptide)
            problems.append(ProblemSignal(
                "low_beta_cell_reserve", "Low beta-cell reserve signal", "warning", "report", evidence
            ))

        potassium = marker("POTASSIUM")
        potassium_value = cls._num((potassium or {}).get("value"))
        if potassium_value is not None and cls._above_range(potassium):
            severity = "urgent" if potassium_value >= 5.5 else "warning"
            evidence = cls._marker_evidence("POTASSIUM", potassium)
            alerts.append(AlertSignal(
                "hyperkalemia_risk", severity, "Potassium above range",
                f"Potassium is {potassium_value:g}, above the report reference range.",
                evidence,
            ))

        identity_alert = cls._identity_mismatch_alert(report)
        if identity_alert:
            alerts.append(identity_alert)

        return problems, alerts

    @classmethod
    def extract_from_questionnaire(cls, answers: Iterable[Dict[str, Any]]) -> tuple[list[ProblemSignal], list[AlertSignal]]:
        problems: list[ProblemSignal] = []
        alerts: list[AlertSignal] = []

        for row in answers:
            answer = str(row.get("answer") or "").strip()
            if not answer:
                continue
            text = " ".join([
                str(row.get("description") or ""),
                answer,
                str(row.get("topic_name") or ""),
            ]).lower()
            evidence = {
                "question_id": row.get("question_id"),
                "topic_name": row.get("topic_name"),
                "question": row.get("description"),
                "answer": row.get("answer"),
                "answer_id": row.get("answer_id"),
            }

            if any(key in text for key in ["tooth", "teeth", "gum", "dental", "bleeding gums"]):
                problems.append(ProblemSignal(
                    "oral_health_risk", "Oral health symptom reported", "warning", "questionnaire", evidence
                ))
                alerts.append(AlertSignal(
                    "oral_health_risk", "warning", "Oral health symptom",
                    "Questionnaire reports dental or gum symptoms; review for infection risk and dental referral.",
                    evidence,
                ))

            if any(key in text for key in ["chest pain", "chest tightness", "breathless", "blackout", "sudden falls"]):
                alerts.append(AlertSignal(
                    "cardiorespiratory_red_flag", "emergency", "Cardiorespiratory red flag",
                    "Questionnaire reports chest symptoms, breathlessness, blackout, or falls.",
                    evidence,
                ))

        return problems, alerts

    @classmethod
    def extract_from_cgm(
        cls,
        readings: Iterable[Dict[str, Any]],
        latest_ts: Optional[datetime],
    ) -> tuple[list[ProblemSignal], list[AlertSignal]]:
        alerts: list[AlertSignal] = []
        rows = list(readings)
        values = [cls._num(r.get("mgdl")) for r in rows]
        values = [v for v in values if v is not None]

        severe_lows = [v for v in values if v < 54]
        lows = [v for v in values if v < 70]
        highs = [v for v in values if v > 300]

        if severe_lows:
            alerts.append(AlertSignal(
                "severe_hypoglycemia", "emergency", "Severe hypoglycemia detected",
                f"{len(severe_lows)} CGM readings below 54 mg/dL in the last 7 days.",
                {"count": len(severe_lows), "min_glucose": min(severe_lows), "window_days": 7},
            ))
        elif len(lows) >= 2:
            alerts.append(AlertSignal(
                "repeated_hypoglycemia", "urgent", "Repeated hypoglycemia detected",
                f"{len(lows)} CGM readings below 70 mg/dL in the last 7 days.",
                {"count": len(lows), "min_glucose": min(lows), "window_days": 7},
            ))

        if highs:
            alerts.append(AlertSignal(
                "severe_hyperglycemia", "urgent", "Severe hyperglycemia detected",
                f"{len(highs)} CGM readings above 300 mg/dL in the last 7 days.",
                {"count": len(highs), "max_glucose": max(highs), "window_days": 7},
            ))

        if latest_ts:
            latest = latest_ts if latest_ts.tzinfo else latest_ts.replace(tzinfo=timezone.utc)
            hours = (datetime.now(timezone.utc) - latest.astimezone(timezone.utc)).total_seconds() / 3600
            if hours > 48:
                alerts.append(AlertSignal(
                    "no_cgm_sync", "warning", "No recent CGM sync",
                    f"No CGM readings have synced for {int(hours)} hours.",
                    {"latest_ts": latest.isoformat(), "hours_since_sync": round(hours, 1)},
                ))

        return [], alerts

    @staticmethod
    def evidence_fingerprint(alert_type: str, evidence: Dict[str, Any]) -> str:
        payload = json.dumps({"alert_type": alert_type, "evidence": evidence}, sort_keys=True, default=str)
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    @staticmethod
    def _dedupe_problems(signals: Iterable[ProblemSignal]) -> list[ProblemSignal]:
        seen = set()
        result = []
        for signal in signals:
            key = (signal.problem_key, signal.source)
            if key not in seen:
                seen.add(key)
                result.append(signal)
        return result

    @classmethod
    def _dedupe_alerts(cls, signals: Iterable[AlertSignal]) -> list[AlertSignal]:
        seen = set()
        result = []
        for signal in signals:
            key = (signal.alert_type, cls.evidence_fingerprint(signal.alert_type, signal.evidence_json))
            if key not in seen:
                seen.add(key)
                result.append(signal)
        return result

    @staticmethod
    def _find_marker(raw_data: Dict[str, Any], name: str) -> Optional[Dict[str, Any]]:
        normalized = ClinicalSignalExtractor._norm(name)
        for key, value in raw_data.items():
            if ClinicalSignalExtractor._norm(str(key)) == normalized and isinstance(value, dict):
                return value
        return None

    @staticmethod
    def _input_marker(analysis_input: Dict[str, Any], name: str) -> Optional[Dict[str, Any]]:
        normalized = ClinicalSignalExtractor._norm(name)
        for key, value in analysis_input.items():
            if ClinicalSignalExtractor._norm(str(key)) == normalized:
                return {"value": value, "unit": None, "normal_range": None, "indicator": None}
        return None

    @staticmethod
    def _norm(value: str) -> str:
        return "".join(ch for ch in value.lower() if ch.isalnum())

    @staticmethod
    def _num(value: Any) -> Optional[float]:
        try:
            if value is None or value == "":
                return None
            return float(value)
        except (TypeError, ValueError):
            return None

    @classmethod
    def _above_range(cls, marker: Optional[Dict[str, Any]]) -> bool:
        if not marker:
            return False
        value = cls._num(marker.get("value"))
        rng = marker.get("normal_range")
        if value is None:
            return False
        if marker.get("indicator") == "RED":
            return True
        if isinstance(rng, list) and len(rng) >= 2:
            high = cls._num(rng[1])
            return high is not None and value > high
        return False

    @classmethod
    def _below_range(cls, marker: Optional[Dict[str, Any]]) -> bool:
        if not marker:
            return False
        value = cls._num(marker.get("value"))
        rng = marker.get("normal_range")
        if value is None:
            return False
        if marker.get("indicator") == "BLUE":
            return True
        if isinstance(rng, list) and rng:
            low = cls._num(rng[0])
            return low is not None and value < low
        return False

    @staticmethod
    def _marker_evidence(name: str, marker: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        marker = marker or {}
        return {
            "marker": name,
            "value": marker.get("value"),
            "unit": marker.get("unit"),
            "normal_range": marker.get("normal_range"),
            "indicator": marker.get("indicator"),
        }

    @staticmethod
    def _identity_mismatch_alert(report: Dict[str, Any]) -> Optional[AlertSignal]:
        top_name = str(report.get("name") or "").strip()
        analysis = report.get("analysis") if isinstance(report.get("analysis"), dict) else {}
        patient_info = analysis.get("patientInfo") if isinstance(analysis.get("patientInfo"), dict) else {}
        patient_name = str(patient_info.get("name") or report.get("patient_name") or "").strip()
        if top_name and patient_name and ClinicalSignalExtractor._norm(top_name) != ClinicalSignalExtractor._norm(patient_name):
            evidence = {"report_name": top_name, "patient_info_name": patient_name}
            return AlertSignal(
                "report_identity_mismatch", "warning", "Report identity mismatch",
                "Report name does not match patient information; verify before clinical use.",
                evidence,
            )
        return None
