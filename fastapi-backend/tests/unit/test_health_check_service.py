from __future__ import annotations

from unittest.mock import MagicMock

from src.services.health_check_service import check_pool_stats, check_scheduler


def test_check_pool_stats_returns_ok_with_raw_stats():
    pool = MagicMock()
    pool.get_stats.return_value = {"pool_size": 5, "pool_available": 3, "requests_waiting": 0}

    result = check_pool_stats(pool)

    assert result["status"] == "ok"
    assert result["details"] == {"pool_size": 5, "pool_available": 3, "requests_waiting": 0}


def test_check_pool_stats_returns_down_on_error():
    pool = MagicMock()
    pool.get_stats.side_effect = RuntimeError("pool closed")

    result = check_pool_stats(pool)

    assert result["status"] == "down"
    assert "pool closed" in result["message"]


def test_check_scheduler_returns_ok_with_jobs_when_running():
    job = MagicMock()
    job.id = "nightly_phase_evaluation"
    job.next_run_time.isoformat.return_value = "2026-09-09T02:00:00+00:00"

    scheduler = MagicMock()
    scheduler.running = True
    scheduler.get_jobs.return_value = [job]

    result = check_scheduler(scheduler)

    assert result["status"] == "ok"
    assert result["details"]["jobs"] == [
        {"id": "nightly_phase_evaluation", "next_run_time": "2026-09-09T02:00:00+00:00"}
    ]


def test_check_scheduler_returns_down_when_not_running():
    scheduler = MagicMock()
    scheduler.running = False

    result = check_scheduler(scheduler)

    assert result["status"] == "down"


def test_check_scheduler_returns_down_when_none():
    result = check_scheduler(None)

    assert result["status"] == "down"
