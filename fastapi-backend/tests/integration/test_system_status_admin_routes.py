from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.auth import require_staff


def _fake_pool():
    pool = MagicMock()
    pool.get_stats.return_value = {"pool_size": 5, "pool_available": 5}
    conn = AsyncMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool.connection = MagicMock(return_value=ctx)
    return pool


def _fake_scheduler():
    scheduler = MagicMock()
    scheduler.running = True
    scheduler.get_jobs.return_value = []
    return scheduler


@pytest.fixture
async def status_client():
    app = create_app()
    app.state.pool = _fake_pool()
    app.state.scheduler = _fake_scheduler()
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "technical_admin"}

    with patch(
        "src.routes.system_status_admin.deep_health_report",
        new=AsyncMock(return_value={
            "status": "ok",
            "timestamp": "2026-09-08T00:00:00Z",
            "checks": {
                "database": {"status": "ok", "message": "ok"},
                "redis": {"status": "ok", "message": "ok"},
                "jwt_secret": {"status": "ok", "message": "ok"},
            },
        }),
    ), patch(
        "src.routes.system_status_admin.CronRunHistoryRepository",
    ) as mock_repo_cls:
        mock_repo = AsyncMock()
        mock_repo.get_latest = AsyncMock(return_value=None)
        mock_repo_cls.return_value = mock_repo
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            yield client

    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_system_status_includes_pool_and_scheduler_checks(status_client):
    resp = await status_client.get("/v1/admin/system-status")

    assert resp.status_code == 200
    body = resp.json()
    assert body["checks"]["connection_pool"]["status"] == "ok"
    assert body["checks"]["connection_pool"]["details"] == {"pool_size": 5, "pool_available": 5}
    assert body["checks"]["scheduler"]["status"] == "ok"
    # Overall status is not necessarily "ok" here — food_worker/turn_server read real
    # filesystem .env files (not mocked) and may legitimately be "degraded" in this
    # test environment; connection_pool and scheduler are what this test verifies.


@pytest.mark.asyncio
async def test_system_status_forbidden_for_non_technical_admin():
    app = create_app()
    app.state.pool = _fake_pool()
    app.state.scheduler = _fake_scheduler()
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "doctor"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/admin/system-status")

    assert resp.status_code == 403
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_system_status_includes_food_worker_turn_and_cron_checks(status_client):
    resp = await status_client.get("/v1/admin/system-status")

    assert resp.status_code == 200
    body = resp.json()
    assert "food_worker" in body["checks"]
    assert "turn_server" in body["checks"]
    assert "cron_phase_evaluation" in body["checks"]
    assert "cron_erasure_finalization" in body["checks"]
    assert body["checks"]["cron_phase_evaluation"]["status"] == "degraded"  # never run (mocked None)
