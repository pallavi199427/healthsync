from __future__ import annotations

from datetime import date

import pytest

from src.cognito_auth import Actor
from src.routes.users import get_profile
from src.services.report_analysis.local_api_adapter import (
    adapt_medications,
    adapt_questionnaire_responses,
    adapt_user_profile,
)
from src.services.report_analysis.pipeline import run_analysis_pipeline


def test_adapt_user_profile_produces_legacy_content_shape():
    adapted = adapt_user_profile(
        {
            "user_id": 132,
            "display_name": "Test User",
            "email": "test@example.com",
            "phone": "9999999999",
            "dob": date(1990, 1, 1),
            "sex": "female",
            "height_cm": 165,
            "weight_kg": 72,
            "age": 35,
            "is_diabetic": True,
            "diabetic_duration": "5 Years",
            "is_on_insulin": False,
            "is_on_medication": True,
            "hba1c_value": 8.1,
            "clinical_phenotype": "IR",
            "target_thresholds": {"hba1c": 6.5},
        },
        user_id=132,
    )

    assert adapted["content"]["id"] == "132"
    assert adapted["content"]["diabeticDuration"] == "5 Years"
    assert adapted["content"]["height"] == 165
    assert adapted["content"]["weight"] == 72
    assert adapted["content"]["dob"] == "1990-01-01"


def test_adapt_medications_maps_fields_and_skips_paused_rows():
    adapted = adapt_medications(
        {
            "medications": [
                {
                    "medication_name": "Metformin",
                    "medication_type": "Medication",
                    "dosage": "500mg",
                    "frequency": "1-0-0",
                    "start_date": date(2025, 12, 2),
                    "end_date": date(2026, 1, 2),
                    "is_paused": False,
                },
                {
                    "medication_name": "Paused",
                    "medication_type": "Medication",
                    "dosage": "10mg",
                    "frequency": "0-0-1",
                    "start_date": date(2025, 12, 2),
                    "end_date": None,
                    "is_paused": True,
                },
            ]
        }
    )

    assert adapted == [
        {
            "medicationName": "Metformin",
            "medicationType": "Medication",
            "dosage": "500mg",
            "frequency": "1-0-0",
            "startDate": "2025-12-02",
            "endDate": "2026-01-02",
        }
    ]


def test_adapt_questionnaire_responses_uses_answer_values_and_negative_tokens():
    adapted = adapt_questionnaire_responses(
        {
            "responses": [
                {"answer": "  numbness/tingling/burning in your hands or feet  "},
                {"answer": "NO"},
                {"answer": "None of the above"},
                {"answer": " urinary infection in the last 1 year "},
                {"answer": None},
            ]
        }
    )

    assert adapted["Neuropathy"] == [True]
    assert adapted["Nephropathy"] == [True, False]
    assert adapted["Gastroparesis"] == [False, False, False, False, False]


@pytest.mark.asyncio
async def test_get_profile_route_returns_local_profile_object():
    class _Repo:
        async def get_user_profile(self, user_id: str):
            return {"user_id": 132, "diabetic_duration": "5 Years"}

    result = await get_profile("132", actor=Actor(kind="patient", id="132"), repo=_Repo())

    assert result == {"user_id": 132, "diabetic_duration": "5 Years"}


@pytest.mark.asyncio
async def test_get_profile_route_returns_empty_object_when_missing():
    class _Repo:
        async def get_user_profile(self, user_id: str):
            return None

    result = await get_profile("404", actor=Actor(kind="patient", id="404"), repo=_Repo())

    assert result == {}


@pytest.mark.asyncio
async def test_get_profile_route_rejects_mismatched_user_id():
    from src.exceptions import AuthorizationError

    class _Repo:
        async def get_user_profile(self, user_id: str):
            return {"user_id": 132, "diabetic_duration": "5 Years"}

    with pytest.raises(AuthorizationError):
        await get_profile("132", actor=Actor(kind="patient", id="999"), repo=_Repo())


class _FakeClient:
    def __init__(self, profile=None, questionnaire=None, medications=None):
        self._profile = profile
        self._questionnaire = questionnaire
        self._medications = medications

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return None

    async def get_user_profile(self, user_id: int):
        if isinstance(self._profile, Exception):
            raise self._profile
        return self._profile

    async def get_questionnaire_responses(self, user_id: int):
        if isinstance(self._questionnaire, Exception):
            raise self._questionnaire
        return self._questionnaire

    async def get_medications(self, user_id: int, active_only: bool = True):
        if isinstance(self._medications, Exception):
            raise self._medications
        return self._medications


@pytest.mark.asyncio
async def test_pipeline_uses_local_api_enrichment(monkeypatch):
    captured = {}

    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.make_report_analysis_api_client",
        lambda **kwargs: _FakeClient(
            profile={
                "user_id": 132,
                "sex": "female",
                "height_cm": 165,
                "weight_kg": 72,
                "diabetic_duration": "5 Years",
            },
            questionnaire={
                "responses": [
                    {"answer": "Numbness/Tingling/Burning in your hands or feet"},
                ]
            },
            medications={
                "medications": [
                    {
                        "medication_name": "Metformin",
                        "medication_type": "Medication",
                        "dosage": "500mg",
                        "frequency": "1-0-0",
                        "start_date": "2025-12-02",
                        "end_date": "2026-01-02",
                        "is_paused": False,
                    }
                ]
            },
        ),
    )
    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.parse_thyrocare_xml",
        lambda xml: ({"name": "Patient", "gender": "female"}, {}, {"HbA1c": 8.4}),
    )

    def _fake_process_report(**kwargs):
        captured.update(kwargs)
        return {"patientInfo": {"name": "Patient"}, "userProfile": kwargs.get("user_profile")}

    monkeypatch.setattr("src.services.report_analysis.pipeline.process_report", _fake_process_report)
    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.check_eligibility",
        lambda output, user_profile=None: {"ok": True},
    )

    result = await run_analysis_pipeline("<xml/>", 132)

    assert result["name"] == "Patient"
    assert captured["height"] == 165
    assert captured["weight"] == 72
    assert captured["user_profile"]["content"]["diabeticDuration"] == "5 Years"
    assert captured["questionnaire_responses"]["Neuropathy"] == [True]
    assert captured["medications"][0]["medicationName"] == "Metformin"


@pytest.mark.asyncio
async def test_pipeline_continues_when_local_api_call_fails(monkeypatch):
    captured = {}

    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.make_report_analysis_api_client",
        lambda **kwargs: _FakeClient(
            profile={"user_id": 6, "sex": "male", "height_cm": 170, "weight_kg": 80},
            questionnaire={"responses": [{"answer": "None of the above"}]},
            medications=RuntimeError("boom"),
        ),
    )
    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.parse_thyrocare_xml",
        lambda xml: ({"name": "Patient", "gender": "male"}, {}, {"HbA1c": 8.4}),
    )

    def _fake_process_report(**kwargs):
        captured.update(kwargs)
        return {"patientInfo": {"name": "Patient"}}

    monkeypatch.setattr("src.services.report_analysis.pipeline.process_report", _fake_process_report)
    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.check_eligibility",
        lambda output, user_profile=None: {"ok": True},
    )

    await run_analysis_pipeline("<xml/>", 6)

    assert captured["medications"] == []
    assert captured["questionnaire_responses"]["Neuropathy"] == [False]


@pytest.mark.asyncio
async def test_pipeline_prefers_explicit_height_and_weight(monkeypatch):
    captured = {}

    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.make_report_analysis_api_client",
        lambda **kwargs: _FakeClient(
            profile={"user_id": 7, "sex": "male", "height_cm": 165, "weight_kg": 72},
            questionnaire={"responses": []},
            medications={"medications": []},
        ),
    )
    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.parse_thyrocare_xml",
        lambda xml: ({"name": "Patient", "gender": "male"}, {}, {"HbA1c": 8.4}),
    )

    def _fake_process_report(**kwargs):
        captured.update(kwargs)
        return {"patientInfo": {"name": "Patient"}}

    monkeypatch.setattr("src.services.report_analysis.pipeline.process_report", _fake_process_report)
    monkeypatch.setattr(
        "src.services.report_analysis.pipeline.check_eligibility",
        lambda output, user_profile=None: {"ok": True},
    )

    await run_analysis_pipeline("<xml/>", 7, height=180, weight=90)

    assert captured["height"] == 180
    assert captured["weight"] == 90
