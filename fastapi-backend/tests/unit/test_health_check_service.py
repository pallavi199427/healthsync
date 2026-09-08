from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, AsyncMock, patch, PropertyMock

import httpx
import pytest

from src.services.health_check_service import check_pool_stats, check_scheduler, check_cognito, _timed_check
from src.services.health_check_service import check_cron_job, check_food_worker_config, check_turn_config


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


@pytest.mark.asyncio
async def test_check_cognito_ok_when_jwks_reachable():
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {"keys": [{"kid": "abc"}]}

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("src.services.health_check_service.settings.COGNITO_USER_POOL_ID", "us-east-1_abc123"):
        with patch("src.services.health_check_service.httpx.AsyncClient", return_value=mock_client):
            result = await check_cognito()

    assert result["status"] == "ok"
    assert "1 key" in result["message"] or "keys" in result["message"]


@pytest.mark.asyncio
async def test_check_cognito_degraded_when_not_configured():
    with patch("src.services.health_check_service.settings.COGNITO_USER_POOL_ID", ""):
        result = await check_cognito()

    assert result["status"] == "degraded"
    assert "not configured" in result["message"]


@pytest.mark.asyncio
async def test_check_cognito_down_on_http_error():
    mock_client = AsyncMock()
    mock_client.get = AsyncMock(side_effect=httpx.ConnectError("refused"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("src.services.health_check_service.settings.COGNITO_USER_POOL_ID", "us-east-1_abc123"):
        with patch("src.services.health_check_service.httpx.AsyncClient", return_value=mock_client):
            result = await _timed_check(check_cognito)

    assert result["status"] == "down"


def test_check_cron_job_ok_when_recent_success():
    now = datetime.now(timezone.utc)
    latest = {
        "status": "success", "started_at": now - timedelta(hours=6),
        "finished_at": now - timedelta(hours=6) + timedelta(minutes=5),
        "details": {"success": 10, "failed": 0, "total": 10},
    }
    result = check_cron_job(latest, max_age_hours=30)
    assert result["status"] == "ok"


def test_check_cron_job_down_when_last_run_failed():
    now = datetime.now(timezone.utc)
    latest = {
        "status": "failed", "started_at": now - timedelta(hours=6),
        "finished_at": now - timedelta(hours=6) + timedelta(minutes=1),
        "details": {"success": 0, "failed": 10, "total": 10},
    }
    result = check_cron_job(latest, max_age_hours=30)
    assert result["status"] == "down"


def test_check_cron_job_degraded_when_stale():
    now = datetime.now(timezone.utc)
    latest = {
        "status": "success", "started_at": now - timedelta(hours=48),
        "finished_at": now - timedelta(hours=48) + timedelta(minutes=5),
        "details": {},
    }
    result = check_cron_job(latest, max_age_hours=30)
    assert result["status"] == "degraded"


def test_check_cron_job_degraded_when_never_run():
    result = check_cron_job(None, max_age_hours=30)
    assert result["status"] == "degraded"
    assert "never" in result["message"].lower()
