from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from psycopg import AsyncConnection

from src.repositories.app_settings_repo import AppSettingsRepository


def _repo_with_fetchall(rows):
    conn = AsyncMock(spec=AsyncConnection)
    cursor = AsyncMock()
    cursor.fetchall = AsyncMock(return_value=rows)
    cursor.execute = AsyncMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=cursor)
    ctx.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=ctx)
    return AppSettingsRepository(conn), cursor


@pytest.mark.asyncio
async def test_get_all_returns_key_value_dict():
    repo, _ = _repo_with_fetchall([("COMPANY_NAME", "Acme"), ("DEFAULT_BLOOD_TEST_SEQUENCE", "3")])
    result = await repo.get_all()
    assert result == {"COMPANY_NAME": "Acme", "DEFAULT_BLOOD_TEST_SEQUENCE": "3"}


@pytest.mark.asyncio
async def test_get_all_empty_table():
    repo, _ = _repo_with_fetchall([])
    result = await repo.get_all()
    assert result == {}


@pytest.mark.asyncio
async def test_set_upserts_with_actor():
    repo, cursor = _repo_with_fetchall([])
    await repo.set("COMPANY_NAME", "New Name", updated_by="staff:1:technical_admin")

    cursor.execute.assert_awaited_once()
    query, params = cursor.execute.await_args.args
    assert "ON CONFLICT" in query
    assert params == ("COMPANY_NAME", "New Name", "staff:1:technical_admin")
