"""
Auth-boundary tests for health_ingest.py's patient-only routes — same class of fix
as nutrition.py: these previously trusted an unverified x-user-id header outright.
"""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor, get_health_repo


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
    resp = await health_client.get("/v1/health/metrics/daily")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_get_daily_metrics_staff_rejected(health_app, health_client):
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")
    resp = await health_client.get("/v1/health/metrics/daily")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_daily_metrics_always_scoped_to_callers_own_id(health_app, health_client):
    fake_repo = AsyncMock()
    fake_repo.get_metrics_for_days = AsyncMock(return_value=[])
    health_app.dependency_overrides[get_health_repo] = lambda: fake_repo
    health_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await health_client.get("/v1/health/metrics/daily")

    assert resp.status_code == 200
    _, kwargs = fake_repo.get_metrics_for_days.await_args
    assert kwargs["user_id"] == "42"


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
