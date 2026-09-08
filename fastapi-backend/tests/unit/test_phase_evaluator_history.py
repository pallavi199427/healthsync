"""
Verifies that both nightly cron jobs (phase evaluator, erasure finalizer) still record a
"failed" run-history row when an exception is raised in the main body *before*
record_run() would normally be reached (e.g. the initial DB query throws) — and that the
original exception still propagates out of the function afterward, so APScheduler's own
error handling/logging sees the failure exactly as it does today.
"""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest


class _FakePoolConnCtx:
    """Async context manager mimicking pool.connection() — yields a fresh AsyncMock conn."""

    def __init__(self, conn):
        self._conn = conn

    async def __aenter__(self):
        return self._conn

    async def __aexit__(self, *exc):
        return False


def _make_pool(conn_factory):
    """conn_factory() -> conn returned by pool.connection(); called fresh each time."""
    pool = MagicMock()
    pool.connection = MagicMock(side_effect=lambda: _FakePoolConnCtx(conn_factory()))
    return pool


@pytest.mark.asyncio
async def test_phase_evaluator_records_failed_run_and_reraises_on_early_exception():
    from src.cron import phase_evaluator

    boom = RuntimeError("get_all_active_patients blew up")

    # Pool used for phase_evaluator's own connections (the initial query) — never actually
    # used since PhaseRepository.get_all_active_patients is patched to raise directly, but
    # a connection object must still be handed out for the `async with pool.connection()`.
    query_conn = AsyncMock()
    pool = _make_pool(lambda: query_conn)

    mock_repo_instance = AsyncMock()
    mock_repo_cls = MagicMock(return_value=mock_repo_instance)

    with patch("src.db.get_pool", return_value=pool), \
         patch(
             "src.repositories.phase_repo.PhaseRepository.get_all_active_patients",
             AsyncMock(side_effect=boom),
         ), \
         patch("src.repositories.cron_run_history_repo.CronRunHistoryRepository", mock_repo_cls):

        with pytest.raises(RuntimeError, match="get_all_active_patients blew up"):
            await phase_evaluator.run_nightly_phase_evaluation()

    mock_repo_instance.record_run.assert_called_once()
    args, kwargs = mock_repo_instance.record_run.call_args
    assert args[0] == "nightly_phase_evaluation"
    assert kwargs["status"] == "failed"
    assert kwargs["details"] == {"error": "get_all_active_patients blew up"}


@pytest.mark.asyncio
async def test_erasure_finalizer_records_failed_run_and_reraises_on_early_exception():
    from src.cron import erasure_finalizer

    boom = RuntimeError("grace-period SELECT blew up")

    cur = AsyncMock()
    cur.execute = AsyncMock(side_effect=boom)
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=False)

    query_conn = AsyncMock()
    query_conn.cursor = MagicMock(return_value=cur)
    pool = _make_pool(lambda: query_conn)

    mock_repo_instance = AsyncMock()
    mock_repo_cls = MagicMock(return_value=mock_repo_instance)

    with patch("src.db.get_pool", return_value=pool), \
         patch("src.repositories.cron_run_history_repo.CronRunHistoryRepository", mock_repo_cls):

        with pytest.raises(RuntimeError, match="grace-period SELECT blew up"):
            await erasure_finalizer.run_nightly_erasure_finalization()

    mock_repo_instance.record_run.assert_called_once()
    args, kwargs = mock_repo_instance.record_run.call_args
    assert args[0] == "nightly_erasure_finalization"
    assert kwargs["status"] == "failed"
    assert kwargs["details"] == {"error": "grace-period SELECT blew up"}
