from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.auth import require_staff
from src.db import get_db


@pytest.fixture
async def audit_client():
    app = create_app()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "technical_admin"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client

    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_list_audit_log_returns_entries(audit_client, monkeypatch):
    from src.repositories.audit_log_repo import AuditLogRepository

    async def fake_list_recent(self, conn, limit=50, offset=0, action=None):
        return [{
            "id": 1, "occurred_at": datetime(2026, 9, 8, tzinfo=timezone.utc),
            "actor": "staff:1:technical_admin", "action": "settings.updated",
            "resource_type": "app_settings", "resource_id": "COMPANY_NAME",
            "metadata": {"old_value": "A", "new_value": "B"}, "ip_address": None,
        }]

    async def fake_count(self, conn, action=None):
        return 1

    monkeypatch.setattr(AuditLogRepository, "list_recent", fake_list_recent)
    monkeypatch.setattr(AuditLogRepository, "count", fake_count)

    resp = await audit_client.get("/v1/admin/audit-log")

    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    assert body["entries"][0]["action"] == "settings.updated"


@pytest.mark.asyncio
async def test_audit_log_forbidden_for_non_technical_admin():
    app = create_app()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "doctor"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/admin/audit-log")

    assert resp.status_code == 403
    app.dependency_overrides.clear()
