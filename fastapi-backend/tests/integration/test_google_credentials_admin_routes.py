from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.auth import require_staff
from src.db import get_db
from src.appointments.core.google_client import get_google_service
from src.repositories.google_credentials_repo import GoogleCredentialsRepository
from src.routes.deps import get_audit_log_repo, get_google_credentials_repo

NOW = datetime(2026, 9, 8, 12, 0, tzinfo=timezone.utc)

SERVICE_ACCOUNT_JSON = (
    '{"type": "service_account", "client_email": "svc@example.iam.gserviceaccount.com", '
    '"private_key": "-----BEGIN PRIVATE KEY-----\\nfake\\n-----END PRIVATE KEY-----\\n"}'
)


class FakeGoogleCredentialsRepo:
    def __init__(self):
        self._plaintext: str | None = None
        self._metadata: dict | None = None

    async def get(self):
        return self._plaintext

    async def set(self, credential_json: str, updated_by: str) -> None:
        self._plaintext = credential_json
        self._metadata = {"updated_at": NOW, "updated_by": updated_by}

    async def get_metadata(self):
        return self._metadata


class FakeAuditLogRepo:
    def __init__(self):
        self.records: list[dict] = []

    async def record(self, actor, action, resource_type=None, resource_id=None, metadata=None, ip_address=None):
        self.records.append({"actor": actor, "action": action, "metadata": metadata})


@pytest.fixture
async def admin_client():
    app = create_app()
    fake_repo = FakeGoogleCredentialsRepo()
    fake_audit = FakeAuditLogRepo()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_google_credentials_repo] = lambda: fake_repo
    app.dependency_overrides[get_audit_log_repo] = lambda: fake_audit
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "technical_admin"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client, fake_repo, fake_audit

    app.dependency_overrides.clear()
    get_google_service.cache_clear()


@pytest.mark.asyncio
async def test_get_status_when_unconfigured(admin_client):
    client, _repo, _audit = admin_client

    resp = await client.get("/v1/admin/google-credential")

    assert resp.status_code == 200
    assert resp.json() == {"configured": False, "updated_at": None, "updated_by": None}


@pytest.mark.asyncio
async def test_put_valid_credential_succeeds_and_never_echoes_it_back(admin_client):
    client, repo, audit = admin_client

    resp = await client.put("/v1/admin/google-credential", json={"credential_json": SERVICE_ACCOUNT_JSON})

    assert resp.status_code == 200
    body = resp.json()
    assert body["configured"] is True
    assert body["updated_by"] == "staff:1:technical_admin"
    assert "credential_json" not in body
    assert SERVICE_ACCOUNT_JSON not in resp.text
    assert await repo.get() == SERVICE_ACCOUNT_JSON
    assert audit.records[-1]["action"] == "google_credential.rotated"
    assert audit.records[-1]["metadata"] == {"updated_by": "staff:1:technical_admin"}


@pytest.mark.asyncio
async def test_put_rejects_non_service_account_json(admin_client):
    client, _repo, _audit = admin_client

    resp = await client.put("/v1/admin/google-credential", json={"credential_json": '{"type": "user"}'})

    assert resp.status_code == 422
    assert resp.json()["error"] == "validation_error"


@pytest.mark.asyncio
async def test_put_rejects_invalid_json():
    app = create_app()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "technical_admin"}
    app.dependency_overrides[get_google_credentials_repo] = lambda: FakeGoogleCredentialsRepo()
    app.dependency_overrides[get_audit_log_repo] = lambda: FakeAuditLogRepo()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.put("/v1/admin/google-credential", json={"credential_json": "not json"})

    assert resp.status_code == 422
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_non_technical_admin_forbidden():
    app = create_app()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "doctor"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/admin/google-credential")

    assert resp.status_code == 403
    app.dependency_overrides.clear()
