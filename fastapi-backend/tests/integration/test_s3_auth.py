"""
Auth-boundary tests for s3.py's patient-only routes. get_download_url is the
clearest example of the pre-fix vulnerability: it checked that the requested
filename's path prefix matched the caller-supplied x-user-id header — but since
that header was never verified, a caller could set it to any other patient's id
and read that prefix straight back, defeating the "check" entirely.
"""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.cognito_auth import Actor
from src.db import get_db
from src.routes.deps import get_actor


@pytest.fixture
async def s3_app(mock_conn):
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def s3_client(s3_app):
    async with AsyncClient(transport=ASGITransport(app=s3_app), base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_download_url_missing_auth_rejected(s3_client):
    resp = await s3_client.get("/v1/s3/download-url", params={"filename": "food_log/42/photo.jpg"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_download_url_staff_rejected(s3_app, s3_client):
    s3_app.dependency_overrides[get_actor] = lambda: Actor(kind="staff", id="1", role="doctor")
    resp = await s3_client.get("/v1/s3/download-url", params={"filename": "food_log/42/photo.jpg"})
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_download_url_rejects_another_patients_file(s3_app, s3_client):
    """
    The core regression: patient 42 must not be able to fetch patient 99's file
    just by naming it in the query string — the prefix check now compares against
    the VERIFIED actor id, not a value the caller could set to anything before.
    """
    s3_app.dependency_overrides[get_actor] = lambda: Actor(kind="patient", id="42")

    resp = await s3_client.get("/v1/s3/download-url", params={"filename": "food_log/99/photo.jpg"})

    assert resp.status_code == 404
