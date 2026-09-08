from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor


@pytest.fixture
async def bootstrap_client(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


async def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_patient_can_access_own_bootstrap(bootstrap_client):
    bootstrap_client.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")
    async with await _client(bootstrap_client) as client:
        resp = await client.get("/v1/users/42/bootstrap")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_patient_cannot_access_another_patients_bootstrap(bootstrap_client):
    bootstrap_client.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")
    async with await _client(bootstrap_client) as client:
        resp = await client.get("/v1/users/99/bootstrap")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_staff_can_access_any_patients_bootstrap(bootstrap_client):
    bootstrap_client.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")
    async with await _client(bootstrap_client) as client:
        resp = await client.get("/v1/users/99/bootstrap")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_missing_auth_rejected(bootstrap_client):
    # No get_actor override — falls through to the real dependency, which requires
    # a Bearer token.
    async with await _client(bootstrap_client) as client:
        resp = await client.get("/v1/users/42/bootstrap")
    assert resp.status_code == 401
