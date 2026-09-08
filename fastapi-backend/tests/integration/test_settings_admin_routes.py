from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.routes.deps import get_app_settings_repo, get_audit_log_repo, require_technical_admin
from src.settings import settings


class FakeAppSettingsRepo:
    def __init__(self):
        self.saved: dict[str, tuple[str, str]] = {}  # key -> (value, updated_by)

    async def set(self, key: str, value: str, updated_by: str) -> None:
        self.saved[key] = (value, updated_by)

    async def get_all(self):
        return {k: v for k, (v, _) in self.saved.items()}


class FakeAuditLogRepo:
    def __init__(self):
        self.records: list[dict] = []

    async def record(self, actor, action, resource_type=None, resource_id=None,
                      metadata=None, ip_address=None):
        self.records.append({
            "actor": actor, "action": action, "resource_type": resource_type,
            "resource_id": resource_id, "metadata": metadata, "ip_address": ip_address,
        })


@pytest.fixture
async def settings_app():
    app = create_app()
    fake_repo = FakeAppSettingsRepo()
    fake_audit = FakeAuditLogRepo()
    app.dependency_overrides[get_app_settings_repo] = lambda: fake_repo
    app.dependency_overrides[get_audit_log_repo] = lambda: fake_audit
    app.dependency_overrides[require_technical_admin] = lambda: {"sub": "1", "role": "technical_admin"}
    yield app, fake_repo, fake_audit
    app.dependency_overrides.clear()


@pytest.fixture
async def settings_client(settings_app):
    app, fake_repo, fake_audit = settings_app
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client, fake_repo, fake_audit


@pytest.mark.asyncio
async def test_list_settings_as_technical_admin(settings_client):
    client, _, _ = settings_client
    resp = await client.get("/v1/admin/settings")
    assert resp.status_code == 200
    data = resp.json()
    keys = {item["key"] for item in data["settings"]}
    assert "COMPANY_NAME" in keys
    assert "DATABASE_URL" not in keys
    assert "JWT_SECRET" not in keys


@pytest.mark.asyncio
async def test_list_settings_requires_technical_admin():
    app = create_app()
    # No override: falls through to real auth, which requires a valid staff JWT.
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/admin/settings")
    assert resp.status_code in (401, 403, 422)
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_list_settings_rejects_program_admin():
    from src.auth import create_token

    app = create_app()
    # No dependency override: exercise the real require_technical_admin
    # dependency against a real (but wrong-role) staff JWT.
    token = create_token(staff_id=1, role="program_admin")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/v1/admin/settings", headers={"Authorization": f"Bearer {token}"},
        )
    assert resp.status_code == 403
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_update_setting_allowed_key(settings_client):
    client, fake_repo, fake_audit = settings_client
    resp = await client.patch("/v1/admin/settings", json={"key": "COMPANY_NAME", "value": "New Co"})

    assert resp.status_code == 200
    assert resp.json()["value"] == "New Co"
    assert settings.COMPANY_NAME == "New Co"
    assert fake_repo.saved["COMPANY_NAME"][0] == "New Co"
    assert any(r["action"] == "settings.updated" for r in fake_audit.records)

    settings.COMPANY_NAME = "Revival360"  # restore, since `settings` is a shared singleton


@pytest.mark.asyncio
async def test_update_setting_rejects_non_allowlisted_key(settings_client):
    client, fake_repo, _ = settings_client
    resp = await client.patch("/v1/admin/settings", json={"key": "DATABASE_URL", "value": "evil"})

    assert resp.status_code == 422
    assert "DATABASE_URL" not in fake_repo.saved
    assert "postgresql" in settings.DATABASE_URL  # unchanged


@pytest.mark.asyncio
async def test_update_setting_rejects_jwt_secret(settings_client):
    client, fake_repo, _ = settings_client
    resp = await client.patch("/v1/admin/settings", json={"key": "JWT_SECRET", "value": "evil"})

    assert resp.status_code == 422
    assert "JWT_SECRET" not in fake_repo.saved


@pytest.mark.asyncio
async def test_enable_email_verification_rejected_without_ses_config(settings_client, monkeypatch):
    client, fake_repo, _ = settings_client
    monkeypatch.setattr(settings, "AWS_ACCESS_KEY_ID", "")
    monkeypatch.setattr(settings, "AWS_SECRET_ACCESS_KEY", "")

    resp = await client.patch(
        "/v1/admin/settings", json={"key": "EMAIL_VERIFICATION_ENABLED", "value": True},
    )

    assert resp.status_code == 422
    assert "EMAIL_VERIFICATION_ENABLED" not in fake_repo.saved
    assert settings.EMAIL_VERIFICATION_ENABLED is False


@pytest.mark.asyncio
async def test_enable_email_verification_allowed_with_ses_config(settings_client, monkeypatch):
    client, fake_repo, _ = settings_client
    monkeypatch.setattr(settings, "AWS_ACCESS_KEY_ID", "real-key")
    monkeypatch.setattr(settings, "AWS_SECRET_ACCESS_KEY", "real-secret")
    monkeypatch.setattr(settings, "FROM_EMAIL", "verified@example.com")

    resp = await client.patch(
        "/v1/admin/settings", json={"key": "EMAIL_VERIFICATION_ENABLED", "value": True},
    )

    assert resp.status_code == 200
    assert settings.EMAIL_VERIFICATION_ENABLED is True
    settings.EMAIL_VERIFICATION_ENABLED = False  # restore
