from __future__ import annotations

from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

import src.core.rate_limit as rate_limit_module
from src.app import create_app
from src.exceptions import ConflictError
from src.routes.deps import get_audit_log_repo, get_staff_repo


@pytest.fixture(autouse=True)
def _reset_redis_client():
    # rate_limit.py caches a module-level Redis client lazily bound to whichever
    # asyncio event loop first created it. pytest-asyncio tears down the loop
    # after each function-scoped test, so a cached client from a prior test
    # raises "Event loop is closed" here — reset it so every test in this file
    # gets a client bound to its own current loop.
    rate_limit_module._redis_client = None
    yield
    rate_limit_module._redis_client = None


class FakeAuditLogRepo:
    def __init__(self):
        self.records: list[dict] = []

    async def record(self, actor, action, resource_type=None, resource_id=None,
                      metadata=None, ip_address=None):
        self.records.append({
            "actor": actor, "action": action, "resource_type": resource_type,
            "resource_id": resource_id, "metadata": metadata, "ip_address": ip_address,
        })


class FakeStaffRepo:
    def __init__(self):
        self._by_email: dict[str, dict] = {}
        self._next_id = 1

    def _by_id(self, staff_id: int):
        return next((s for s in self._by_email.values() if s["id"] == staff_id), None)

    async def get_staff_by_email(self, email: str):
        return self._by_email.get(email)

    async def get_staff_by_id(self, staff_id: int):
        return self._by_id(staff_id)

    async def create_staff(self, email, password_hash, full_name, role, is_active=True,
                            email_verified_at=None):
        if email in self._by_email:
            raise ConflictError("email_already_registered")
        staff = {
            "id": self._next_id, "email": email, "password_hash": password_hash,
            "full_name": full_name, "role": role, "is_active": is_active,
            "email_verified_at": email_verified_at,
        }
        self._next_id += 1
        self._by_email[email] = staff
        return staff

    async def set_active(self, staff_id: int, is_active: bool):
        staff = self._by_id(staff_id)
        if staff:
            staff["is_active"] = is_active
        return staff

    async def set_email_verified(self, staff_id: int):
        staff = self._by_id(staff_id)
        if staff is None or staff["email_verified_at"] is not None:
            return None
        staff["email_verified_at"] = datetime.now(timezone.utc)
        return staff

    async def list_pending_staff(self):
        return [
            s for s in self._by_email.values()
            if not s["is_active"] and s["email_verified_at"] is not None
        ]


@pytest.fixture
async def staff_auth_app():
    app = create_app()
    fake_repo = FakeStaffRepo()
    fake_audit = FakeAuditLogRepo()
    app.dependency_overrides[get_staff_repo] = lambda: fake_repo
    app.dependency_overrides[get_audit_log_repo] = lambda: fake_audit
    yield app, fake_repo, fake_audit
    app.dependency_overrides.clear()


@pytest.fixture
async def staff_auth_client(staff_auth_app):
    app, fake_repo, fake_audit = staff_auth_app
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client, fake_repo, fake_audit


@pytest.mark.asyncio
async def test_signup_rejects_program_admin_role(staff_auth_client):
    client, _, _ = staff_auth_client
    resp = await client.post("/v1/staff/signup", json={
        "email": "wannabe-admin@test.com", "password": "Password1", "full_name": "X", "role": "program_admin",
    })
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_signup_rejects_technical_admin_role(staff_auth_client):
    client, _, _ = staff_auth_client
    resp = await client.post("/v1/staff/signup", json={
        "email": "wannabe-tech@test.com", "password": "Password1", "full_name": "X", "role": "technical_admin",
    })
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_signup_rejects_health_coach_role(staff_auth_client):
    client, _, _ = staff_auth_client
    resp = await client.post("/v1/staff/signup", json={
        "email": "wannabe-coach@test.com", "password": "Password1", "full_name": "X", "role": "health_coach",
    })
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_signup_allows_doctor_creates_inactive_no_token(staff_auth_client):
    client, fake_repo, fake_audit = staff_auth_client
    resp = await client.post("/v1/staff/signup", json={
        "email": "new.doctor@test.com", "password": "Password1", "full_name": "Dr. New", "role": "doctor",
    })
    assert resp.status_code == 201
    data = resp.json()
    assert data["status"] == "pending_approval"
    assert "token" not in data

    created = fake_repo._by_email["new.doctor@test.com"]
    assert created["is_active"] is False
    assert created["role"] == "doctor"

    assert any(r["action"] == "signup.pending_approval" for r in fake_audit.records)


@pytest.mark.asyncio
async def test_signup_allows_dha_admin_creates_inactive(staff_auth_client):
    client, fake_repo, _ = staff_auth_client
    resp = await client.post("/v1/staff/signup", json={
        "email": "new.dha@test.com", "password": "Password1", "full_name": "DHA New", "role": "dha_admin",
    })
    assert resp.status_code == 201
    assert fake_repo._by_email["new.dha@test.com"]["is_active"] is False


@pytest.mark.asyncio
async def test_login_rejected_immediately_after_signup(staff_auth_client):
    client, _, _ = staff_auth_client
    await client.post("/v1/staff/signup", json={
        "email": "pending.doctor@test.com", "password": "Password1", "full_name": "Dr. Pending", "role": "doctor",
    })

    resp = await client.post("/v1/staff/login", json={
        "email": "pending.doctor@test.com", "password": "Password1",
    })
    assert resp.status_code == 403
    assert resp.json()["error"] == "authorization_error"


@pytest.mark.asyncio
async def test_login_succeeds_after_program_admin_activates(staff_auth_client):
    client, fake_repo, _ = staff_auth_client
    signup_resp = await client.post("/v1/staff/signup", json={
        "email": "activated.doctor@test.com", "password": "Password1", "full_name": "Dr. Activated", "role": "doctor",
    })
    staff_id = signup_resp.json()["staff_id"]

    await fake_repo.set_active(staff_id, True)

    resp = await client.post("/v1/staff/login", json={
        "email": "activated.doctor@test.com", "password": "Password1",
    })
    assert resp.status_code == 200
    assert "token" in resp.json()


@pytest.mark.asyncio
async def test_duplicate_email_signup_rejected(staff_auth_client):
    client, _, _ = staff_auth_client
    body = {"email": "dupe@test.com", "password": "Password1", "full_name": "X", "role": "doctor"}
    first = await client.post("/v1/staff/signup", json=body)
    assert first.status_code == 201

    second = await client.post("/v1/staff/signup", json=body)
    assert second.status_code == 409


# ── Flag-off behavior (the default, current-day path) ──────────────────────
# EMAIL_VERIFICATION_ENABLED defaults to False until SES is configured. These
# tests prove the switch being off doesn't disrupt the approval-only flow
# that already worked before this feature — this is the state the app
# actually runs in today.

@pytest.mark.asyncio
async def test_signup_auto_verifies_when_flag_off(staff_auth_client):
    client, fake_repo, _ = staff_auth_client
    resp = await client.post("/v1/staff/signup", json={
        "email": "flagoff.doctor@test.com", "password": "Password1", "full_name": "Dr. FlagOff", "role": "doctor",
    })
    assert resp.status_code == 201
    created = fake_repo._by_email["flagoff.doctor@test.com"]
    assert created["email_verified_at"] is not None


@pytest.mark.asyncio
async def test_pending_queue_includes_auto_verified_signup_when_flag_off(staff_auth_client):
    client, fake_repo, _ = staff_auth_client
    await client.post("/v1/staff/signup", json={
        "email": "flagoff.queue@test.com", "password": "Password1", "full_name": "Dr. Queue", "role": "doctor",
    })
    pending = await fake_repo.list_pending_staff()
    assert any(s["email"] == "flagoff.queue@test.com" for s in pending)
