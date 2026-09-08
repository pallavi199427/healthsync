from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from ..constants import api_path
from ..services.health_check_service import (
    check_pool_stats,
    check_scheduler,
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

    report["status"] = overall_status(
        checks, required=("database", "redis", "jwt_secret", "connection_pool", "scheduler")
    )
    return report
