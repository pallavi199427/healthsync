from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.routes.deps import get_staff_repo, require_program_admin


class FakeStaffRepo:
    async def list_pending_staff(self):
        return [
            {"id": 10, "email": "pending1@test.com", "full_name": "Pending One",
             "role": "doctor", "is_active": False, "email_verified": True,
             "created_at": "2026-09-01T00:00:00Z"},
        ]


@pytest.fixture
async def pending_client():
    app = create_app()
    app.dependency_overrides[get_staff_repo] = lambda: FakeStaffRepo()
    app.dependency_overrides[require_program_admin] = lambda: {"sub": "1", "role": "program_admin"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_list_pending_staff_as_program_admin(pending_client):
    resp = await pending_client.get("/v1/staff/pending")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["staff"]) == 1
    assert data["staff"][0]["email"] == "pending1@test.com"
    assert data["staff"][0]["is_active"] is False


@pytest.mark.asyncio
async def test_list_pending_staff_requires_program_admin():
    app = create_app()
    app.dependency_overrides[get_staff_repo] = lambda: FakeStaffRepo()
    # No override for require_program_admin: falls through to real auth.
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/staff/pending")
    assert resp.status_code in (401, 403, 422)
    app.dependency_overrides.clear()
