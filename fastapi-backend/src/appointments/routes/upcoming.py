from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, Query
from ...constants import api_path
from psycopg import AsyncConnection

from ...db import get_db
from ...routes.deps import require_staff_actor
from ..repositories.doctor_repo import get_all_calendar_ids
from ..schemas.appointments import UpcomingEventsResponse
from ..services import appointment_service

router = APIRouter(prefix=api_path(), tags=["system"])
logger = logging.getLogger(__name__)


@router.get("/upcoming", response_model=UpcomingEventsResponse)
async def get_upcoming_events(
    hours: int = Query(0, ge=0, le=24, description="Hours ahead to look for events"),
    minutes: int = Query(30, ge=0, le=59, description="Additional minutes ahead"),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendars = await get_all_calendar_ids(conn)
    events, failed = appointment_service.list_upcoming_events(calendars, hours=hours, minutes=minutes)
    msg = "ok" if not failed else f"partial results — {len(failed)} calendar(s) failed"
    return UpcomingEventsResponse(events=events, total=len(events), message=msg, failed_calendars=failed)
