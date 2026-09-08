from __future__ import annotations

import time
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from jose import jwt

import src.core.rate_limit as rate_limit_module
from src.app import create_app
from src.auth import _SECRET, _ALGORITHM, create_token, create_email_verification_token
from src.exceptions import ConflictError
from src.routes import staff_auth
from src.routes.deps import get_audit_log_repo, get_staff_repo
from src.settings import settings


@pytest.fixture(autouse=True)
async def _reset_redis_client():
    rate_limit_module._redis_client = None
    yield
    # Flush this file's rate-limit keys so the shared per-IP bucket
    # (every request in this test file comes from the same test-client IP)
    # doesn't bleed budget between tests — e.g. test_resend_verification_rate_limited
    # needs its own fresh IP-bucket allowance, not whatever earlier tests left behind.
    redis = rate_limit_module.get_redis()
    keys = await redis.keys("ratelimit:resend-verification:*")
    if keys:
        await redis.delete(*keys)
    rate_limit_module._redis_client = None


@pytest.fixture(autouse=True)
def _enable_email_verification(monkeypatch):
    monkeypatch.setattr(settings, "EMAIL_VERIFICATION_ENABLED", True)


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
async def verification_app():
    app = create_app()
    fake_repo = FakeStaffRepo()
    fake_audit = FakeAuditLogRepo()
    app.dependency_overrides[get_staff_repo] = lambda: fake_repo
    app.dependency_overrides[get_audit_log_repo] = lambda: fake_audit
    yield app, fake_repo, fake_audit
    app.dependency_overrides.clear()


@pytest.fixture
async def verification_client(verification_app):
    app, fake_repo, fake_audit = verification_app
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client, fake_repo, fake_audit


@pytest.mark.asyncio
async def test_signup_sends_verification_email_and_creates_unverified(verification_client):
    client, fake_repo, fake_audit = verification_client
    with patch.object(staff_auth, "send_verification_email", AsyncMock(return_value=True)) as mock_send:
        resp = await client.post("/v1/staff/signup", json={
            "email": "verify.doctor@test.com", "password": "Password1",
            "full_name": "Dr. Verify", "role": "doctor",
        })

    assert resp.status_code == 201
    data = resp.json()
    assert "token" not in data
    assert "verify your address" in data["message"]

    created = fake_repo._by_email["verify.doctor@test.com"]
    assert created["email_verified_at"] is None

    mock_send.assert_awaited_once()
    assert any(r["action"] == "signup.verification_email_sent" for r in fake_audit.records)


@pytest.mark.asyncio
async def test_verify_email_success(verification_client):
    client, fake_repo, fake_audit = verification_client
    staff = await fake_repo.create_staff(
        email="tobe.verified@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )
    token = create_email_verification_token(staff["id"], staff["email"])

    resp = await client.get("/v1/staff/verify-email", params={"token": token})

    assert resp.status_code == 200
    assert resp.json()["ok"] is True
    assert fake_repo._by_email["tobe.verified@test.com"]["email_verified_at"] is not None
    assert any(r["action"] == "email.verified" for r in fake_audit.records)


@pytest.mark.asyncio
async def test_verify_email_invalid_token_rejected(verification_client):
    client, _, _ = verification_client
    resp = await client.get("/v1/staff/verify-email", params={"token": "not-a-real-token"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_verify_email_expired_token_rejected(verification_client):
    client, fake_repo, _ = verification_client
    staff = await fake_repo.create_staff(
        email="expired@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )
    expired_payload = {
        "sub": str(staff["id"]), "email": staff["email"],
        "purpose": "email_verification", "exp": int(time.time()) - 60,
    }
    expired_token = jwt.encode(expired_payload, _SECRET, algorithm=_ALGORITHM)

    resp = await client.get("/v1/staff/verify-email", params={"token": expired_token})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_verify_email_rejects_login_token_wrong_purpose(verification_client):
    client, fake_repo, _ = verification_client
    staff = await fake_repo.create_staff(
        email="wrongpurpose@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )
    login_token = create_token(staff["id"], staff["role"])

    resp = await client.get("/v1/staff/verify-email", params={"token": login_token})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_verify_email_idempotent_on_second_click(verification_client):
    client, fake_repo, _ = verification_client
    staff = await fake_repo.create_staff(
        email="replay@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )
    token = create_email_verification_token(staff["id"], staff["email"])

    first = await client.get("/v1/staff/verify-email", params={"token": token})
    second = await client.get("/v1/staff/verify-email", params={"token": token})

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["ok"] is True


@pytest.mark.asyncio
async def test_login_rejected_unverified_before_approved(verification_client):
    client, fake_repo, _ = verification_client
    await fake_repo.create_staff(
        email="unverified.login@test.com",
        password_hash="$2b$12$notarealhashbutok",
        full_name="X", role="doctor", is_active=False,
    )
    # Use the real hash_password so verify_password matches.
    from src.auth import hash_password
    fake_repo._by_email["unverified.login@test.com"]["password_hash"] = hash_password("Password1")

    resp = await client.post("/v1/staff/login", json={
        "email": "unverified.login@test.com", "password": "Password1",
    })
    assert resp.status_code == 403
    assert resp.json()["message"] == "email_not_verified"


@pytest.mark.asyncio
async def test_login_rejected_inactive_after_verified(verification_client):
    client, fake_repo, _ = verification_client
    from src.auth import hash_password
    staff = await fake_repo.create_staff(
        email="verified.pending@test.com", password_hash=hash_password("Password1"),
        full_name="X", role="doctor", is_active=False,
    )
    await fake_repo.set_email_verified(staff["id"])

    resp = await client.post("/v1/staff/login", json={
        "email": "verified.pending@test.com", "password": "Password1",
    })
    assert resp.status_code == 403
    assert resp.json()["message"] == "account_inactive"


@pytest.mark.asyncio
async def test_login_succeeds_after_verify_and_approve(verification_client):
    client, fake_repo, _ = verification_client
    from src.auth import hash_password
    staff = await fake_repo.create_staff(
        email="full.flow@test.com", password_hash=hash_password("Password1"),
        full_name="X", role="doctor", is_active=False,
    )
    await fake_repo.set_email_verified(staff["id"])
    await fake_repo.set_active(staff["id"], True)

    resp = await client.post("/v1/staff/login", json={
        "email": "full.flow@test.com", "password": "Password1",
    })
    assert resp.status_code == 200
    assert "token" in resp.json()


@pytest.mark.asyncio
async def test_pending_queue_excludes_unverified_signups(verification_client):
    client, fake_repo, _ = verification_client
    verified = await fake_repo.create_staff(
        email="verified.forqueue@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )
    await fake_repo.set_email_verified(verified["id"])
    await fake_repo.create_staff(
        email="unverified.forqueue@test.com", password_hash="x", full_name="Y", role="doctor", is_active=False,
    )

    pending = await fake_repo.list_pending_staff()
    emails = {s["email"] for s in pending}
    assert "verified.forqueue@test.com" in emails
    assert "unverified.forqueue@test.com" not in emails


@pytest.mark.asyncio
async def test_resend_verification_generic_response_for_unknown_email(verification_client):
    client, _, _ = verification_client
    resp = await client.post("/v1/staff/resend-verification", json={"email": "nobody@test.com"})
    assert resp.status_code == 200
    assert resp.json()["ok"] is True


@pytest.mark.asyncio
async def test_resend_verification_generic_response_for_already_verified(verification_client):
    client, fake_repo, _ = verification_client
    staff = await fake_repo.create_staff(
        email="already.verified@test.com", password_hash="x", full_name="X", role="doctor", is_active=True,
    )
    await fake_repo.set_email_verified(staff["id"])

    resp = await client.post("/v1/staff/resend-verification", json={"email": "already.verified@test.com"})
    assert resp.status_code == 200
    assert resp.json()["ok"] is True


@pytest.mark.asyncio
async def test_resend_verification_sends_for_real_unverified_account(verification_client):
    client, fake_repo, _ = verification_client
    await fake_repo.create_staff(
        email="needs.resend@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )

    with patch.object(staff_auth, "send_verification_email", AsyncMock(return_value=True)) as mock_send:
        resp = await client.post("/v1/staff/resend-verification", json={"email": "needs.resend@test.com"})

    assert resp.status_code == 200
    mock_send.assert_awaited_once()


@pytest.mark.asyncio
async def test_resend_verification_rate_limited(verification_client):
    client, fake_repo, _ = verification_client
    await fake_repo.create_staff(
        email="ratelimited@test.com", password_hash="x", full_name="X", role="doctor", is_active=False,
    )

    with patch.object(staff_auth, "send_verification_email", AsyncMock(return_value=True)):
        for _ in range(staff_auth._RESEND_VERIFICATION_MAX_ATTEMPTS):
            resp = await client.post("/v1/staff/resend-verification", json={"email": "ratelimited@test.com"})
            assert resp.status_code == 200
        final = await client.post("/v1/staff/resend-verification", json={"email": "ratelimited@test.com"})

    assert final.status_code == 429
