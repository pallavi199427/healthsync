"""Integration tests for user routes — uses mock DB via dependency override."""
from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor


@pytest.mark.asyncio
async def test_create_user_requires_id(test_client, mock_conn):
    """POST /v1/users with no id should be rejected — users.id is a non-nullable
    integer column; even with the auto-increment default added for self-signup,
    this route (used by the external-id creation path) still requires an
    explicit id rather than relying on that default."""
    resp = await test_client.post("/v1/users", json={})

    assert resp.status_code == 422
    assert resp.json()["error"] == "validation_error"


@pytest.mark.asyncio
async def test_create_user_with_id_succeeds(test_client, mock_conn):
    """POST /v1/users with a numeric id should create the user."""
    mock_cursor = AsyncMock()
    mock_cursor.execute = AsyncMock()
    mock_cursor.fetchone = AsyncMock(return_value=None)

    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_cursor)
    ctx.__aexit__ = AsyncMock(return_value=False)
    mock_conn.cursor = lambda **kwargs: ctx

    with patch("src.routes.users.get_revival_client") as mock_revival:
        mock_client = AsyncMock()
        mock_client.get_user_profile = AsyncMock(side_effect=ValueError("not numeric"))
        mock_revival.return_value = mock_client

        resp = await test_client.post("/v1/users", json={"id": "132"})

    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert data["id"] == "132"


@pytest.fixture
async def users_app(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def users_client(users_app):
    async with AsyncClient(transport=ASGITransport(app=users_app), base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_upsert_profile_missing_auth(users_client):
    """POST /v1/users/profile with no auth at all → 401."""
    resp = await users_client.post(
        "/v1/users/profile",
        json={"displayName": "Test User"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_upsert_profile_invalid_dob(users_app, users_client):
    """POST /v1/users/profile with bad dob format → 422."""
    users_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="1")

    resp = await users_client.post(
        "/v1/users/profile",
        json={"dob": "15/05/1990"},
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_upsert_profile_rejects_staff(users_app, users_client):
    """Staff cannot use this patient-self-service endpoint — 403."""
    users_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")

    resp = await users_client.post(
        "/v1/users/profile",
        json={"displayName": "Test User"},
    )
    assert resp.status_code == 403
