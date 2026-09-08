from __future__ import annotations

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from ..services.health_check_service import deep_health_report, readiness_report

router = APIRouter(tags=["system"])


@router.get("/readyz")
async def readyz():
    report = await readiness_report()
    status_code = 200 if report["status"] == "ok" else 503
    return JSONResponse(status_code=status_code, content=report)


@router.get("/health/deep")
async def health_deep(
    fail_on_error: bool = Query(False, description="Return HTTP 503 when overall status is not ok."),
):
    report = await deep_health_report()
    status_code = 503 if fail_on_error and report["status"] != "ok" else 200
    return JSONResponse(status_code=status_code, content=report)

