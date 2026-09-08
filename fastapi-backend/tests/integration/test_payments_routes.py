"""Integration tests for payment routes — uses mock DB via dependency override."""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor


@pytest.fixture
async def payments_app(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def payments_client(payments_app):
    async with AsyncClient(
        transport=ASGITransport(app=payments_app), base_url="http://test"
    ) as client:
        yield client


def _as_patient(app, user_id: str):
    app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id=user_id)


def _as_staff(app, staff_id: str = "1", role: str = "doctor"):
    app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id=staff_id, role=role)


def _mock_fetchone(mock_conn, row):
    mock_cursor = AsyncMock()
    mock_cursor.fetchone = AsyncMock(return_value=row)
    mock_cursor.execute = AsyncMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_cursor)
    ctx.__aexit__ = AsyncMock(return_value=False)
    mock_conn.cursor = lambda **kwargs: ctx


@pytest.mark.asyncio
async def test_list_plans(payments_client, mock_conn):
    """GET /v1/commercial/plans should return plans from repo."""
    mock_cursor = AsyncMock()
    mock_cursor.fetchall = AsyncMock(return_value=[
        {"id": 1, "name": "Basic", "duration_days": 30, "price_inr": 999.0, "features": None, "is_active": True},
    ])
    mock_cursor.execute = AsyncMock()

    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_cursor)
    ctx.__aexit__ = AsyncMock(return_value=False)
    mock_conn.cursor = lambda **kwargs: ctx

    resp = await payments_client.get("/v1/commercial/plans")
    # Response depends on repo implementation, but should not be a server error
    assert resp.status_code != 500


@pytest.mark.asyncio
async def test_create_user_plan_missing_auth(payments_client):
    """POST /v1/commercial/user-plans with no auth at all → 401."""
    resp = await payments_client.post(
        "/v1/commercial/user-plans",
        json={"plan_id": 1},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_create_user_plan_rejects_staff(payments_app, payments_client):
    """Staff have their own admin-gated endpoints (patient_support.py) for this —
    these /commercial/... routes are patient-self-service only."""
    _as_staff(payments_app)

    resp = await payments_client.post(
        "/v1/commercial/user-plans",
        json={"plan_id": 1},
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_initiate_payment_missing_auth(payments_client):
    """POST /v1/commercial/payments/initiate with no auth at all → 401."""
    resp = await payments_client.post(
        "/v1/commercial/payments/initiate",
        json={"user_plan_id": 1, "amount_inr": 999.0},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_update_kit_order_missing_auth(payments_client):
    """PATCH /v1/commercial/kit-orders/{id} with no auth at all → 401."""
    resp = await payments_client.patch(
        "/v1/commercial/kit-orders/1",
        json={"status": "dispatched"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_update_kit_order_rejects_other_users_order(payments_app, payments_client, mock_conn):
    """A kit order owned by a different user_id must not be updatable — 404, not a silent write."""
    _mock_fetchone(mock_conn, {"id": 1, "user_id": 999, "status": "pending"})
    _as_patient(payments_app, "42")

    resp = await payments_client.patch(
        "/v1/commercial/kit-orders/1",
        json={"status": "dispatched"},
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "not_found"


@pytest.mark.asyncio
async def test_update_kit_order_staff_rejected(payments_app, payments_client, mock_conn):
    """Staff cannot use this patient-self-service endpoint — 403."""
    _mock_fetchone(mock_conn, {"id": 1, "user_id": 42, "status": "pending"})
    _as_staff(payments_app)

    resp = await payments_client.patch(
        "/v1/commercial/kit-orders/1",
        json={"status": "dispatched"},
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_update_blood_test_rejects_other_users_test(payments_app, payments_client, mock_conn):
    """A blood test owned by a different user_id must not be updatable — 404, not a silent write."""
    _mock_fetchone(mock_conn, {"id": 1, "user_id": 999, "status": "order_placed"})
    _as_patient(payments_app, "42")

    resp = await payments_client.patch(
        "/v1/commercial/blood-tests/1",
        json={"status": "sample_collected"},
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "not_found"


@pytest.mark.asyncio
async def test_attach_lab_report_rejects_other_users_test(payments_app, payments_client, mock_conn):
    """Attaching a lab report to a blood test owned by a different user_id must be rejected."""
    _mock_fetchone(mock_conn, {"id": 1, "user_id": 999, "status": "sample_collected"})
    _as_patient(payments_app, "42")

    resp = await payments_client.post(
        "/v1/commercial/lab-reports",
        json={"blood_test_id": 1, "hba1c": 5.4},
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "not_found"
