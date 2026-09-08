from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest

from src.repositories.google_credentials_repo import GoogleCredentialsRepository


@pytest.fixture
def mock_conn():
    conn = AsyncMock()
    cur = AsyncMock()
    cur.fetchone = AsyncMock(return_value=None)
    cur.execute = AsyncMock()
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=cur)
    return conn, cur


@pytest.mark.asyncio
async def test_set_stores_ciphertext_not_plaintext(mock_conn):
    conn, cur = mock_conn
    repo = GoogleCredentialsRepository(conn)
    plaintext = '{"type": "service_account", "client_email": "x@y.iam.gserviceaccount.com"}'

    await repo.set(plaintext, updated_by="staff:1:technical_admin")

    args = cur.execute.call_args.args
    params = args[1]
    stored_ciphertext = params[1]
    assert stored_ciphertext != plaintext
    assert isinstance(stored_ciphertext, str) and len(stored_ciphertext) > 0


@pytest.mark.asyncio
async def test_get_decrypts_back_to_original(mock_conn):
    conn, cur = mock_conn
    repo = GoogleCredentialsRepository(conn)
    plaintext = '{"type": "service_account", "client_email": "x@y.iam.gserviceaccount.com"}'

    from src.crypto import encrypt

    cur.fetchone = AsyncMock(return_value={"ciphertext": encrypt(plaintext)})

    result = await repo.get()

    assert result == plaintext


@pytest.mark.asyncio
async def test_get_returns_none_when_unset(mock_conn):
    conn, cur = mock_conn
    repo = GoogleCredentialsRepository(conn)
    cur.fetchone = AsyncMock(return_value=None)

    result = await repo.get()

    assert result is None
