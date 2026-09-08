from __future__ import annotations

from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.routes.clinical import get_clinical_service
from src.routes.deps import require_staff_actor


NOW = datetime(2026, 4, 22, 8, 0, tzinfo=timezone.utc)


def problem_row(**overrides):
    return {
        "id": 1,
        "user_id": 132,
        "problem_key": "oral_health_risk",
        "problem_name": "Oral health symptom reported",
        "status": "suspected",
        "severity": "warning",
        "source": "questionnaire",
        "evidence_json": {"answer": "Tooth decay"},
        "review_status": "pending",
        "reviewed_by": None,
        "reviewed_at": None,
        "created_at": NOW,
        "updated_at": NOW,
        **overrides,
    }


def alert_row(**overrides):
    return {
        "id": 2,
        "user_id": 132,
        "alert_type": "pancreatic_enzyme_elevation",
        "severity": "urgent",
        "title": "Elevated lipase",
        "message": "Lipase is 238.6, above the report reference range.",
        "evidence_json": {"marker": "LIPASE", "value": 238.6},
        "evidence_fingerprint": "abc",
        "status": "active",
        "assigned_to": None,
        "triggered_at": NOW,
        "acknowledged_at": None,
        "resolved_at": None,
        "updated_at": NOW,
        **overrides,
    }


class FakeClinicalService:
    async def extract_for_user(self, user_id: int):
        return {
            "user_id": user_id,
            "problems_created": 1,
            "problems_updated": 0,
            "alerts_created": 1,
            "alerts_updated": 0,
            "problems": [problem_row(user_id=user_id)],
            "alerts": [alert_row(user_id=user_id)],
        }

    async def list_problems(self, user_id: int):
        return [problem_row(user_id=user_id)]

    async def list_alerts(self, user_id: int):
        return [alert_row(user_id=user_id)]

    async def review_problem(self, problem_id: int, body, actor: str):
        return problem_row(id=problem_id, status="active", review_status="accepted", reviewed_by=actor, reviewed_at=NOW)

    async def review_alert(self, alert_id: int, body, actor: str):
        return alert_row(id=alert_id, status="acknowledged", acknowledged_at=NOW, assigned_to=actor, reviewed_by=actor, reviewed_at=NOW)


@pytest.fixture
async def clinical_client():
    app = create_app()
    app.dependency_overrides[get_clinical_service] = lambda: FakeClinicalService()
    app.dependency_overrides[require_staff_actor] = lambda: "staff:1:dha_admin"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_extract_endpoint_returns_counts_and_records(clinical_client):
    resp = await clinical_client.post("/v1/clinical/users/132/extract")

    assert resp.status_code == 200
    data = resp.json()
    assert data["problems_created"] == 1
    assert data["alerts_created"] == 1
    assert data["problems"][0]["problem_key"] == "oral_health_risk"
    assert data["alerts"][0]["alert_type"] == "pancreatic_enzyme_elevation"


@pytest.mark.asyncio
async def test_list_and_review_clinical_records(clinical_client):
    alerts = await clinical_client.get("/v1/clinical/users/132/alerts")
    problems = await clinical_client.get("/v1/clinical/users/132/problems")
    reviewed_alert = await clinical_client.patch(
        "/v1/clinical/alerts/2",
        json={"action": "acknowledge", "reviewed_by": "Dr Test"},
    )
    reviewed_problem = await clinical_client.patch(
        "/v1/clinical/problems/1",
        json={"action": "accept", "reviewed_by": "Dr Test"},
    )

    assert alerts.status_code == 200
    assert alerts.json()[0]["severity"] == "urgent"
    assert problems.status_code == 200
    assert problems.json()[0]["review_status"] == "pending"
    assert reviewed_alert.json()["status"] == "acknowledged"
    assert reviewed_problem.json()["review_status"] == "accepted"
