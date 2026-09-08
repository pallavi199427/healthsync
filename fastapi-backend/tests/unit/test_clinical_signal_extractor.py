from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from src.services.clinical_signal_extractor import ClinicalSignalExtractor


USER_132_REPORT = {
    "name": "Arjun Patel",
    "patient_name": "RAYUDU DHANANJAYA",
    "analysis": {
        "patientInfo": {"name": "RAYUDU DHANANJAYA"},
        "rawData": {
            "HbA1c": {"value": 8.4, "unit": "%", "normal_range": [4.6, 5.6], "indicator": "RED"},
            "LIPASE": {"value": 238.6, "unit": "U/L", "normal_range": [30, 140], "indicator": "RED"},
            "C-PEPTIDE": {"value": 1.2, "unit": "ng/mL", "normal_range": [1.9, 3], "indicator": "BLUE"},
            "POTASSIUM": {"value": 5.21, "unit": "mmol/L", "normal_range": [4, 4.4], "indicator": "RED"},
        },
    },
}


class FakeClinicalRepository:
    def __init__(self):
        self.problem_store = {}
        self.alert_store = {}
        self.latest_cgm_ts = datetime(2026, 4, 22, 8, 0, tzinfo=timezone.utc)

    async def get_latest_report_json(self, user_id: int):
        return USER_132_REPORT

    async def get_questionnaire_answers(self, user_id: int):
        return [
            {
                "question_id": 127,
                "topic_name": "Physical Symptoms",
                "description": "Do you experience any of these symptoms?",
                "answer": "Tooth decay",
                "answer_id": None,
            }
        ]

    async def get_recent_glucose_readings(self, user_id: int):
        return []

    async def get_latest_cgm_timestamp(self, user_id: int):
        return self.latest_cgm_ts

    async def upsert_problem(self, data):
        key = (data["user_id"], data["problem_key"], data["source"])
        created = key not in self.problem_store
        row = {
            "id": len(self.problem_store) + 1 if created else self.problem_store[key]["id"],
            "review_status": "pending",
            "reviewed_by": None,
            "reviewed_at": None,
            "created_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
            **data,
        }
        self.problem_store[key] = row
        return row, created

    async def upsert_alert(self, data):
        key = (data["user_id"], data["alert_type"], data["evidence_fingerprint"])
        created = key not in self.alert_store
        row = {
            "id": len(self.alert_store) + 1 if created else self.alert_store[key]["id"],
            "status": "active",
            "assigned_to": None,
            "triggered_at": datetime.now(timezone.utc),
            "acknowledged_at": None,
            "resolved_at": None,
            "updated_at": datetime.now(timezone.utc),
            **data,
        }
        self.alert_store[key] = row
        return row, created

    async def review_problem(self, problem_id: int, fields: dict):
        return {
            "id": problem_id,
            "user_id": 132,
            "problem_key": "oral_health_risk",
            "problem_name": "Oral health symptom reported",
            "status": fields.get("status", "active"),
            "severity": "warning",
            "source": "questionnaire",
            "evidence_json": {"answer": "Tooth decay"},
            "review_status": fields.get("review_status", "accepted"),
            "created_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
            **fields,
        }

    async def review_alert(self, alert_id: int, fields: dict):
        return {
            "id": alert_id,
            "user_id": 132,
            "alert_type": "oral_health_risk",
            "severity": "warning",
            "title": "Oral health symptom reported",
            "message": "Questionnaire response indicates oral health risk.",
            "evidence_json": {"answer": "Tooth decay"},
            "evidence_fingerprint": "abc",
            "triggered_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
            **fields,
        }


def test_user_132_report_markers_generate_expected_signals():
    problems, alerts = ClinicalSignalExtractor.extract_from_report(USER_132_REPORT)

    problem_keys = {p.problem_key for p in problems}
    alert_types = {a.alert_type for a in alerts}

    assert "poor_glycemic_control" in problem_keys
    assert "pancreatic_enzyme_elevation" in problem_keys
    assert "low_beta_cell_reserve" in problem_keys
    assert "poor_glycemic_control" in alert_types
    assert "pancreatic_enzyme_elevation" in alert_types
    assert "hyperkalemia_risk" in alert_types
    assert "report_identity_mismatch" in alert_types


def test_questionnaire_tooth_decay_maps_to_oral_health_risk():
    problems, alerts = ClinicalSignalExtractor.extract_from_questionnaire([
        {
            "question_id": 127,
            "topic_name": "Physical Symptoms",
            "description": "Do you experience any of these symptoms?",
            "answer": "Tooth decay",
            "answer_id": None,
        }
    ])

    assert [p.problem_key for p in problems] == ["oral_health_risk"]
    assert [a.alert_type for a in alerts] == ["oral_health_risk"]


def test_cgm_rules_generate_hypo_hyper_and_missing_sync_alerts():
    latest = datetime.now(timezone.utc) - timedelta(hours=73)
    _, alerts = ClinicalSignalExtractor.extract_from_cgm(
        [{"mgdl": 52}, {"mgdl": 312}, {"mgdl": 340}],
        latest,
    )

    alert_types = {a.alert_type for a in alerts}
    assert "severe_hypoglycemia" in alert_types
    assert "severe_hyperglycemia" in alert_types
    assert "no_cgm_sync" in alert_types


@pytest.mark.asyncio
async def test_extract_for_user_dedupes_on_second_run():
    repo = FakeClinicalRepository()
    service = ClinicalSignalExtractor(repo)

    first = await service.extract_for_user(132)
    second = await service.extract_for_user(132)

    assert first["problems_created"] >= 4
    assert first["alerts_created"] >= 5
    assert second["problems_created"] == 0
    assert second["alerts_created"] == 0
    assert second["problems_updated"] == first["problems_created"]
    assert second["alerts_updated"] == first["alerts_created"]


@pytest.mark.asyncio
async def test_reviews_use_authenticated_actor_and_reason():
    from src.schemas.clinical import AlertReviewRequest, ProblemReviewRequest

    repo = FakeClinicalRepository()
    service = ClinicalSignalExtractor(repo)
    actor = "staff:1:dha_admin"

    problem = await service.review_problem(
        7,
        ProblemReviewRequest(action="accept", reviewed_by="spoofed", review_reason="validated in consult"),
        actor,
    )
    alert = await service.review_alert(
        8,
        AlertReviewRequest(action="acknowledge", reviewed_by="spoofed", review_reason="patient contacted"),
        actor,
    )

    assert problem["reviewed_by"] == actor
    assert problem["review_reason"] == "validated in consult"
    assert alert["reviewed_by"] == actor
    assert alert["assigned_to"] == actor
    assert alert["review_reason"] == "patient contacted"
