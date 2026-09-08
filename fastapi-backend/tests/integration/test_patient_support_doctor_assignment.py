from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.exceptions import NotFoundError
from src.routes.deps import get_dashboard_service, require_program_admin


class FakeDashboardService:
    def __init__(self):
        self.assigned_doctor: tuple[int, int | None] | None = None
        self.assigned_dha: tuple[int, int | None] | None = None

    async def assign_doctor(self, user_id: int, doctor_id: int | None):
        if user_id == 999:
            raise NotFoundError(f"Patient '{user_id}' not found")
        self.assigned_doctor = (user_id, doctor_id)
        return {"id": user_id, "assignedDoctorId": doctor_id}

    async def assign_dha(self, user_id: int, dha_id: int | None):
        if user_id == 999:
            raise NotFoundError(f"Patient '{user_id}' not found")
        self.assigned_dha = (user_id, dha_id)
        return {"id": user_id, "assignedDhaId": dha_id}


@pytest.fixture
async def support_client():
    app = create_app()
    fake_service = FakeDashboardService()
    app.dependency_overrides[get_dashboard_service] = lambda: fake_service
    app.dependency_overrides[require_program_admin] = lambda: {"sub": "1", "role": "program_admin"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        client.fake_service = fake_service  # type: ignore[attr-defined]
        yield client
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_assign_doctor_persists_and_returns_id(support_client):
    resp = await support_client.patch("/v1/dashboard/patient/42/doctor", json={"doctor_id": 7})

    assert resp.status_code == 200
    assert resp.json()["assignedDoctorId"] == 7
    assert support_client.fake_service.assigned_doctor == (42, 7)


@pytest.mark.asyncio
async def test_assign_doctor_null_clears_assignment(support_client):
    resp = await support_client.patch("/v1/dashboard/patient/42/doctor", json={"doctor_id": None})

    assert resp.status_code == 200
    assert resp.json()["assignedDoctorId"] is None
    assert support_client.fake_service.assigned_doctor == (42, None)


@pytest.mark.asyncio
async def test_assign_doctor_missing_patient_404s(support_client):
    resp = await support_client.patch("/v1/dashboard/patient/999/doctor", json={"doctor_id": 7})

    assert resp.status_code == 404
    assert resp.json()["error"] == "not_found"


@pytest.mark.asyncio
async def test_assign_dha_persists_and_returns_id(support_client):
    resp = await support_client.patch("/v1/dashboard/patient/42/dha", json={"dha_id": 9})

    assert resp.status_code == 200
    assert resp.json()["assignedDhaId"] == 9
    assert support_client.fake_service.assigned_dha == (42, 9)


@pytest.mark.asyncio
async def test_assign_doctor_requires_program_admin():
    app = create_app()
    fake_service = FakeDashboardService()
    app.dependency_overrides[get_dashboard_service] = lambda: fake_service
    # No override for require_program_admin: falls through to real auth, which requires a valid staff JWT.
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.patch("/v1/dashboard/patient/42/doctor", json={"doctor_id": 7})
    assert resp.status_code in (401, 403, 422)
    app.dependency_overrides.clear()
