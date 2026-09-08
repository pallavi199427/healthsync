"""
Auth-boundary tests for nutrition.py's patient-only routes. Before this change,
these routes trusted a client-supplied x-user-id header outright with no
verification at all — any caller could read/write any patient's meal data by
setting the header to that patient's id. These tests cover the fix: only a
verified patient identity (via get_actor) can act, and it always acts as itself,
never as an arbitrary id supplied by the caller.
"""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor, get_nutrition_repo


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
    resp = await nutrition_client.get("/v1/nutrition/meals")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_get_meals_staff_rejected(nutrition_app, nutrition_client):
    """This is a patient-self-service endpoint — staff have no business calling it."""
    nutrition_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")
    resp = await nutrition_client.get("/v1/nutrition/meals")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_meals_always_scoped_to_callers_own_id(nutrition_app, nutrition_client):
    """
    The core regression: even if a caller tries to look at another user's meals
    via any request parameter, the query must be scoped to the verified actor's
    own id — there is no user_id parameter on this route at all, which is exactly
    what made the old header-trust bug possible (the header WAS the only identity
    source). Confirm the repo is called with the authenticated actor's id.
    """
    fake_repo = AsyncMock()
    fake_repo.get_meals_for_days = AsyncMock(return_value={})
    nutrition_app.dependency_overrides[get_nutrition_repo] = lambda: fake_repo
    nutrition_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await nutrition_client.get("/v1/nutrition/meals")

    assert resp.status_code == 200
    called_user_id = fake_repo.get_meals_for_days.await_args.args[0]
    assert called_user_id == "42"
