"""
Auth-boundary tests for health_ingest.py's routes. upload_samples/upsert_metrics/
recompute_metrics are patient-self-service (require_patient_actor: only the
caller's own account, no user_id param). get_daily_metrics is different — it
takes an explicit user_id and uses require_patient_access, which additionally
allows a patient's assigned doctor/dha_admin or a program/technical admin to
read it (see routes/deps.py's require_patient_access docstring).
"""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor, get_dashboard_repo, get_health_repo


@pytest.fixture
async def health_app(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def health_client(health_app):
    async with AsyncClient(transport=ASGITransport(app=health_app), base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_get_daily_metrics_missing_auth_rejected(health_client):
    resp = await health_client.get("/v1/health/metrics/daily?user_id=42")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_get_daily_metrics_unassigned_staff_rejected(health_app, health_client):
    """A doctor with no assignment to this patient is denied (no "any staff" fallback)."""
    fake_dashboard_repo = AsyncMock()
    fake_dashboard_repo.get_assignment = AsyncMock(return_value=None)
    health_app.dependency_overrides[get_dashboard_repo] = lambda: fake_dashboard_repo
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")

    resp = await health_client.get("/v1/health/metrics/daily?user_id=42")

    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_daily_metrics_scoped_to_requested_user_id_for_patient(health_app, health_client):
    fake_repo = AsyncMock()
    fake_repo.get_metrics_for_days = AsyncMock(return_value=[])
    health_app.dependency_overrides[get_health_repo] = lambda: fake_repo
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await health_client.get("/v1/health/metrics/daily?user_id=42")

    assert resp.status_code == 200
    _, kwargs = fake_repo.get_metrics_for_days.await_args
    assert kwargs["user_id"] == "42"


@pytest.mark.asyncio
async def test_get_daily_metrics_patient_cannot_access_another_users_data(health_app, health_client):
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await health_client.get("/v1/health/metrics/daily?user_id=99")

    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_daily_metrics_assigned_doctor_allowed(health_app, health_client):
    fake_repo = AsyncMock()
    fake_repo.get_metrics_for_days = AsyncMock(return_value=[])
    fake_dashboard_repo = AsyncMock()
    fake_dashboard_repo.get_assignment = AsyncMock(return_value={"assigned_doctor_id": 1, "assigned_dha_id": None})
    health_app.dependency_overrides[get_health_repo] = lambda: fake_repo
    health_app.dependency_overrides[get_dashboard_repo] = lambda: fake_dashboard_repo
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")

    resp = await health_client.get("/v1/health/metrics/daily?user_id=42")

    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_upsert_metrics_missing_auth_rejected(health_client):
    resp = await health_client.post("/v1/health/metrics/daily", json={"rows": []})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_upsert_metrics_staff_rejected(health_app, health_client):
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")
    resp = await health_client.post("/v1/health/metrics/daily", json={"rows": []})
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_recompute_metrics_missing_auth_rejected(health_client):
    resp = await health_client.post("/v1/health/compute?days=20260314")
    assert resp.status_code == 401
