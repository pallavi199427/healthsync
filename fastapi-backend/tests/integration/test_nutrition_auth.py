"""
Auth-boundary tests for nutrition.py's routes. Most (upload/upsert routes) are
patient-self-service, always acting as the verified actor's own id, never an
arbitrary id supplied by the caller. GET /meals is different — it takes an
explicit user_id and uses require_patient_access, which additionally allows a
patient's assigned doctor/dha_admin or a program/technical admin to read it
(see routes/deps.py's require_patient_access docstring).
"""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor, get_dashboard_repo, get_nutrition_repo


@pytest.fixture
async def nutrition_app(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def nutrition_client(nutrition_app):
    async with AsyncClient(transport=ASGITransport(app=nutrition_app), base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_get_meals_missing_auth_rejected(nutrition_client):
    resp = await nutrition_client.get("/v1/nutrition/meals?user_id=42")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_get_meals_unassigned_staff_rejected(nutrition_app, nutrition_client):
    """A doctor with no assignment to this patient is denied (no "any staff" fallback)."""
    fake_dashboard_repo = AsyncMock()
    fake_dashboard_repo.get_assignment = AsyncMock(return_value=None)
    nutrition_app.dependency_overrides[get_dashboard_repo] = lambda: fake_dashboard_repo
    nutrition_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")

    resp = await nutrition_client.get("/v1/nutrition/meals?user_id=42")

    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_meals_scoped_to_requested_user_id_for_patient(nutrition_app, nutrition_client):
    """Confirm the repo is queried with the requested (and authorized) user_id."""
    fake_repo = AsyncMock()
    fake_repo.get_meals_for_days = AsyncMock(return_value={})
    nutrition_app.dependency_overrides[get_nutrition_repo] = lambda: fake_repo
    nutrition_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await nutrition_client.get("/v1/nutrition/meals?user_id=42")

    assert resp.status_code == 200
    called_user_id = fake_repo.get_meals_for_days.await_args.args[0]
    assert called_user_id == "42"


@pytest.mark.asyncio
async def test_get_meals_patient_cannot_access_another_users_data(nutrition_app, nutrition_client):
    nutrition_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await nutrition_client.get("/v1/nutrition/meals?user_id=99")

    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_meals_assigned_doctor_allowed(nutrition_app, nutrition_client):
    fake_repo = AsyncMock()
    fake_repo.get_meals_for_days = AsyncMock(return_value={})
    fake_dashboard_repo = AsyncMock()
    fake_dashboard_repo.get_assignment = AsyncMock(return_value={"assigned_doctor_id": 1, "assigned_dha_id": None})
    nutrition_app.dependency_overrides[get_nutrition_repo] = lambda: fake_repo
    nutrition_app.dependency_overrides[get_dashboard_repo] = lambda: fake_dashboard_repo
    nutrition_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")

    resp = await nutrition_client.get("/v1/nutrition/meals?user_id=42")

    assert resp.status_code == 200
