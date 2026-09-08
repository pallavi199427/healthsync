from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.repositories.audit_log_repo import AuditLogRepository


@pytest.fixture
def mock_conn():
    conn = AsyncMock()
    cur = AsyncMock()
    cur.fetchall = AsyncMock(return_value=[])
    cur.fetchone = AsyncMock(return_value={"count": 0})
    cur.execute = AsyncMock()
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=cur)
    return conn, cur


@pytest.mark.asyncio
async def test_list_recent_returns_rows(mock_conn):
    conn, cur = mock_conn
    cur.fetchall = AsyncMock(return_value=[
        {
            "id": 1, "occurred_at": datetime(2026, 9, 8, tzinfo=timezone.utc),
            "actor": "staff:1:technical_admin", "action": "settings.updated",
            "resource_type": "app_settings", "resource_id": "COMPANY_NAME",
            "metadata": {"old_value": "A", "new_value": "B"}, "ip_address": None,
        }
    ])
    repo = AuditLogRepository()

    entries = await repo.list_recent(conn, limit=50, offset=0)

    assert len(entries) == 1
    assert entries[0]["action"] == "settings.updated"


@pytest.mark.asyncio
async def test_list_recent_filters_by_action(mock_conn):
    conn, cur = mock_conn
    repo = AuditLogRepository()

    await repo.list_recent(conn, limit=50, offset=0, action="settings.updated")

    args = cur.execute.call_args.args
    assert "action = %s" in args[0]
    assert args[1] == ("settings.updated", 50, 0)


@pytest.mark.asyncio
async def test_count_returns_int(mock_conn):
    conn, cur = mock_conn
    cur.fetchone = AsyncMock(return_value={"count": 42})
    repo = AuditLogRepository()

    total = await repo.count(conn)

    assert total == 42
