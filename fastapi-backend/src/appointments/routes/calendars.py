from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, Query
from ...constants import api_path
from psycopg import AsyncConnection

from ...db import get_db
from ...routes.deps import require_staff_actor
from ..repositories.doctor_repo import get_calendar_id
from ..schemas.availability import CreateCalendarBody, CreateCalendarResponse
from ..services import calendar_service

router = APIRouter(prefix=api_path("calendars"), tags=["calendars"])
logger = logging.getLogger(__name__)


@router.post("", response_model=CreateCalendarResponse)
async def create_calendar(
    body: CreateCalendarBody,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = calendar_service.create_calendar(body.doctor_id)
    logger.info("Calendar created: doctor_id=%s calendar_id=%s", body.doctor_id, calendar_id)
    return CreateCalendarResponse(calendar_id=calendar_id, doctor_id=body.doctor_id)


@router.delete("/{doctor_id}/events")
async def clear_calendar(
    doctor_id: str,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    count = calendar_service.delete_all_events(calendar_id)
    logger.info("Calendar cleared: doctor_id=%s calendar_id=%s deleted_events=%d", doctor_id, calendar_id, count)
    return {"deleted_events": count, "message": "All events deleted from calendar"}
