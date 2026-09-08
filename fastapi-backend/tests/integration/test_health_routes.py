"""Integration tests for health routes — uses mock DB via dependency override."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor


@pytest.fixture
async def health_upload_app(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def health_upload_client(health_upload_app):
    async with AsyncClient(transport=ASGITransport(app=health_upload_app), base_url="http://test") as client:
        yield client


# ── Missing / invalid auth ──────────────────────────────────────────────

@pytest.mark.asyncio
async def test_upload_missing_auth(health_upload_client):
    """POST /v1/health/samples/upload with no auth at all → 401."""
    resp = await health_upload_client.post(
        "/v1/health/samples/upload",
        json={
            "samples": [
                {
                    "type": "heartRate",
                    "start": "2025-03-01T12:00:00Z",
                    "value": 72.0,
                }
            ]
        },
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_upload_staff_rejected(health_upload_app, health_upload_client):
    """Patient-self-service endpoint — staff have no business calling it."""
    health_upload_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")
    resp = await health_upload_client.post(
        "/v1/health/samples/upload",
        json={
            "samples": [
                {
                    "type": "heartRate",
                    "start": "2025-03-01T12:00:00Z",
                    "value": 72.0,
                }
            ]
        },
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_upload_empty_samples(health_upload_app, health_upload_client):
    """POST with empty samples list → 422 validation error."""
    health_upload_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="1")
    resp = await health_upload_client.post(
        "/v1/health/samples/upload",
        json={"samples": []},
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_upload_invalid_stream_type(health_upload_app, health_upload_client):
    """POST with unsupported stream type → 422."""
    health_upload_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="1")
    resp = await health_upload_client.post(
        "/v1/health/samples/upload",
        json={
            "samples": [
                {
                    "type": "madeUpStream",
                    "start": "2025-03-01T12:00:00Z",
                    "value": 1.0,
                }
            ]
        },
    )
    assert resp.status_code == 422


# ── Healthz ──────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_healthz(test_client):
    """GET /healthz should always return 200."""
    resp = await test_client.get("/healthz")
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}
