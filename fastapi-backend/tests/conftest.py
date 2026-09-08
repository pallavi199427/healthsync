"""
Shared test fixtures for HealthSync backend tests.

Uses FastAPI dependency_overrides to inject a mock DB connection,
so tests run without a real database.
"""
from __future__ import annotations

import pytest
from unittest.mock import AsyncMock, MagicMock

from httpx import AsyncClient, ASGITransport
from psycopg import AsyncConnection

from src.app import create_app
from src.db import get_db


@pytest.fixture
def mock_conn():
    """A mock AsyncConnection that satisfies repository constructors."""
    conn = AsyncMock(spec=AsyncConnection)
    # Make cursor() return an async context manager with mock cursor
    mock_cursor = AsyncMock()
    mock_cursor.fetchone = AsyncMock(return_value=None)
    mock_cursor.fetchall = AsyncMock(return_value=[])
    mock_cursor.execute = AsyncMock()

    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_cursor)
    ctx.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=ctx)

    # transaction() context manager
    tx_ctx = AsyncMock()
    tx_ctx.__aenter__ = AsyncMock(return_value=None)
    tx_ctx.__aexit__ = AsyncMock(return_value=False)
    conn.transaction = MagicMock(return_value=tx_ctx)

    return conn


@pytest.fixture
async def test_client(mock_conn):
    """
    An httpx AsyncClient wired to the FastAPI app with DB overridden.
    """
    app = create_app()

    async def _override_get_db():
        yield mock_conn

    app.dependency_overrides[get_db] = _override_get_db

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        yield client

    app.dependency_overrides.clear()
