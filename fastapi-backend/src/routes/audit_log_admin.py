from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from psycopg import AsyncConnection

from ..constants import api_path
from ..db import get_db
from ..repositories import AuditLogRepository
from ..schemas.audit_log import AuditLogListResponse
from .deps import require_technical_admin

router = APIRouter(prefix=api_path("admin/audit-log"), tags=["audit-log-admin"])


@router.get("", response_model=AuditLogListResponse)
async def list_audit_log(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    action: Optional[str] = Query(None),
    token_data: dict = Depends(require_technical_admin),
    conn: AsyncConnection = Depends(get_db),
):
    repo = AuditLogRepository()
    entries = await repo.list_recent(conn, limit=limit, offset=offset, action=action)
    total = await repo.count(conn, action=action)
    return AuditLogListResponse(entries=entries, total=total)
