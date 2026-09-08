from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.repositories.cron_run_history_repo import CronRunHistoryRepository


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
async def test_record_run_inserts_row(mock_conn):
    conn, cur = mock_conn
    repo = CronRunHistoryRepository(conn)
    started = datetime(2026, 9, 8, 2, 0, tzinfo=timezone.utc)
    finished = datetime(2026, 9, 8, 2, 5, tzinfo=timezone.utc)

    await repo.record_run("nightly_phase_evaluation", started, finished, "success", {"success": 10, "failed": 0})

    cur.execute.assert_called_once()
    args = cur.execute.call_args.args
    params = args[1]
    assert params[0] == "nightly_phase_evaluation"
    assert params[3] == "success"


@pytest.mark.asyncio
async def test_get_latest_returns_none_when_no_rows(mock_conn):
    conn, cur = mock_conn
    repo = CronRunHistoryRepository(conn)
    cur.fetchone = AsyncMock(return_value=None)

    result = await repo.get_latest("nightly_phase_evaluation")

    assert result is None


@pytest.mark.asyncio
async def test_get_latest_returns_row(mock_conn):
    conn, cur = mock_conn
    repo = CronRunHistoryRepository(conn)
    cur.fetchone = AsyncMock(return_value={
        "job_id": "nightly_phase_evaluation", "status": "success",
        "started_at": datetime(2026, 9, 8, 2, 0, tzinfo=timezone.utc),
        "finished_at": datetime(2026, 9, 8, 2, 5, tzinfo=timezone.utc),
        "details": {"success": 10, "failed": 0},
    })

    result = await repo.get_latest("nightly_phase_evaluation")

    assert result["status"] == "success"
