from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from ..constants import api_path
from ..repositories.cron_run_history_repo import CronRunHistoryRepository
from ..services.health_check_service import (
    check_cron_job,
    check_food_worker_config,
    check_pool_stats,
    check_scheduler,
    check_turn_config,
    deep_health_report,
    overall_status,
)
from .deps import require_technical_admin

router = APIRouter(prefix=api_path("admin/system-status"), tags=["system-status-admin"])


@router.get("")
async def get_system_status(
    request: Request,
    token_data: dict = Depends(require_technical_admin),
):
    report = await deep_health_report()
    checks = report["checks"]
    checks["connection_pool"] = check_pool_stats(request.app.state.pool)
    checks["scheduler"] = check_scheduler(getattr(request.app.state, "scheduler", None))
    checks["food_worker"] = check_food_worker_config()
    checks["turn_server"] = check_turn_config()

    async with request.app.state.pool.connection() as conn:
        history_repo = CronRunHistoryRepository(conn)
        latest_phase = await history_repo.get_latest("nightly_phase_evaluation")
        latest_erasure = await history_repo.get_latest("nightly_erasure_finalization")
    checks["cron_phase_evaluation"] = check_cron_job(latest_phase)
    checks["cron_erasure_finalization"] = check_cron_job(latest_erasure)

    report["status"] = overall_status(
        checks,
        required=("database", "redis", "jwt_secret", "connection_pool", "scheduler"),
    )
    return report
