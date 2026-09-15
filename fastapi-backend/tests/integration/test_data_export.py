from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor, get_dashboard_repo


@pytest.fixture
async def export_client(mock_conn):
    # dashboard_repo (get_notes/get_protocol) calls conn.execute(...) directly
    # rather than going through conn.cursor() — conftest's mock_conn only stubs
    # the cursor path, so without this, .execute() returns an unconfigured
    # AsyncMock that jsonable_encoder recurses infinitely trying to serialize.
    mock_conn.execute = AsyncMock(return_value=AsyncMock(
        fetchone=AsyncMock(return_value=None),
        fetchall=AsyncMock(return_value=[]),
    ))

    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


async def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_patient_can_export_own_data(export_client):
    export_client.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")
    async with await _client(export_client) as client:
        resp = await client.get("/v1/users/42/data-export")
    assert resp.status_code == 200
    assert resp.json()["exportedBy"] == "self:42"


@pytest.mark.asyncio
async def test_patient_cannot_export_another_patients_data(export_client):
    export_client.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")
    async with await _client(export_client) as client:
        resp = await client.get("/v1/users/99/data-export")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_assigned_doctor_can_export_their_patients_data(export_client):
    """require_patient_access allows an assigned doctor, not any staff (see deps.py)."""
    export_client.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="7", role="doctor")
    export_client.dependency_overrides[get_dashboard_repo] = lambda: AsyncMock(
        get_assignment=AsyncMock(return_value={"assigned_doctor_id": 7, "assigned_dha_id": None})
    )
    async with await _client(export_client) as client:
        resp = await client.get("/v1/users/99/data-export")
    assert resp.status_code == 200
    assert resp.json()["exportedBy"] == "staff:7:doctor"


@pytest.mark.asyncio
async def test_unassigned_staff_cannot_export_patients_data(export_client):
    export_client.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="7", role="doctor")
    async with await _client(export_client) as client:
        resp = await client.get("/v1/users/99/data-export")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_missing_auth_rejected(export_client):
    async with await _client(export_client) as client:
        resp = await client.get("/v1/users/42/data-export")
    assert resp.status_code == 401
