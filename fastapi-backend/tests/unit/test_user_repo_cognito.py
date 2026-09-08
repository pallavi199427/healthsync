from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from psycopg import AsyncConnection

from src.repositories.user_repo import UserRepository


def _repo_with_cursor(fetchone_results: list):
    """
    Builds a UserRepository backed by a single mock cursor whose fetchone()
    returns each of fetchone_results in sequence, matching how
    get_or_create_by_cognito issues its SELECT/INSERT...RETURNING calls in order
    within one `async with self.conn.cursor()` block.
    """
    conn = AsyncMock(spec=AsyncConnection)
    cursor = AsyncMock()
    cursor.fetchone = AsyncMock(side_effect=fetchone_results)
    cursor.execute = AsyncMock()

    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=cursor)
    ctx.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=ctx)

    return UserRepository(conn), cursor


@pytest.mark.asyncio
async def test_existing_cognito_sub_short_circuits():
    repo, cursor = _repo_with_cursor(fetchone_results=[(42,)])

    user_id, is_new = await repo.get_or_create_by_cognito(
        cognito_sub="sub-abc", phone="+911234567890"
    )

    assert (user_id, is_new) == (42, False)
    # Only the cognito_sub lookup + last_login_at update ran — 2 execute calls.
    assert cursor.execute.call_count == 2


@pytest.mark.asyncio
async def test_phone_match_relinks_cognito_sub():
    # First lookup (by cognito_sub) misses, second (by phone) hits.
    repo, cursor = _repo_with_cursor(fetchone_results=[None, (7,)])

    user_id, is_new = await repo.get_or_create_by_cognito(
        cognito_sub="new-sub", phone="+911234567890"
    )

    assert (user_id, is_new) == (7, False)
    # cognito_sub lookup, phone lookup, relink update — 3 execute calls.
    assert cursor.execute.call_count == 3


@pytest.mark.asyncio
async def test_no_match_creates_new_patient():
    # cognito_sub miss, phone miss, INSERT INTO users RETURNING id -> 101,
    # INSERT INTO patient_auth RETURNING user_id -> 101 (won the race).
    repo, cursor = _repo_with_cursor(fetchone_results=[None, None, (101,), (101,)])

    user_id, is_new = await repo.get_or_create_by_cognito(
        cognito_sub="brand-new-sub", phone="+919999999999"
    )

    assert (user_id, is_new) == (101, True)


@pytest.mark.asyncio
async def test_concurrent_signup_race_resolves_to_winning_row():
    # cognito_sub miss, phone miss, new users row created as 202, but the
    # patient_auth insert loses the race (ON CONFLICT DO NOTHING -> no row
    # returned), so it falls back to re-selecting whichever row won (55).
    repo, cursor = _repo_with_cursor(fetchone_results=[None, None, (202,), None, (55,)])

    user_id, is_new = await repo.get_or_create_by_cognito(
        cognito_sub="racing-sub", phone="+918888888888"
    )

    assert (user_id, is_new) == (55, False)
