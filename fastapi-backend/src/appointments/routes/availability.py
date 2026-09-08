from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, Query
from ...constants import api_path
from psycopg import AsyncConnection

from ...db import get_db
from ...routes.deps import require_staff_actor
from ..repositories.doctor_repo import get_calendar_id
from ..schemas.availability import (
    TimeSlotInput,
    WeekPatternDay,
    DayAvailabilityResponse,
    AvailabilityResponse,
    WeeklyAvailabilityResponse,
)
from ..services import availability_service
from pydantic import BaseModel


class DeleteLeaveBody(BaseModel):
    dates: list[str]  # list of "YYYY-MM-DD" strings to unblock

router = APIRouter(prefix=api_path("availability"), tags=["availability"])
logger = logging.getLogger(__name__)


@router.post("/{doctor_id}")
async def set_availability(
    doctor_id: str,
    body: list[DayAvailabilityResponse],
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)

    for day_avail in body:
        if not day_avail.available_slots:
            availability_service.set_full_day_unavailable(calendar_id, day_avail.date)
        else:
            slots = [
                TimeSlotInput(start=slot.start, end=slot.end)
                for slot in day_avail.available_slots
            ]
            availability_service.set_availability(calendar_id, day_avail.date, slots)

    return {"message": "Availability updated successfully"}


@router.put("/{doctor_id}")
async def edit_availability(
    doctor_id: str,
    body: list[DayAvailabilityResponse],
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)

    for day_avail in body:
        if not day_avail.available_slots:
            availability_service.set_full_day_unavailable(calendar_id, day_avail.date)
        else:
            slots = [
                TimeSlotInput(start=slot.start, end=slot.end)
                for slot in day_avail.available_slots
            ]
            availability_service.set_availability(calendar_id, day_avail.date, slots)

    return {"message": "Availability updated successfully"}


@router.post("/{doctor_id}/week-pattern")
async def set_week_pattern(
    doctor_id: str,
    body: dict,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)

    week_pattern = [
        WeekPatternDay(
            day=day_data["day"],
            slots=[
                TimeSlotInput(start=slot["start"], end=slot["end"], duration=slot.get("duration", 60))
                for slot in day_data["slots"]
            ],
        )
        for day_data in body["pattern"]
    ]

    availability_service.set_week_pattern(
        calendar_id=calendar_id,
        week_pattern=week_pattern,
        start_date=body["start_date"],
        end_date=body["end_date"],
    )

    return {"message": "Weekly pattern set successfully"}


@router.post("/{doctor_id}/year-schedule")
async def set_year_schedule(
    doctor_id: str,
    body: dict,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)

    for day_avail in body["schedule"]:
        if not day_avail.get("available_slots"):
            availability_service.set_full_day_unavailable(calendar_id, day_avail["date"])
        else:
            slots = [
                TimeSlotInput(start=slot["start"], end=slot["end"])
                for slot in day_avail["available_slots"]
            ]
            availability_service.set_availability(calendar_id, day_avail["date"], slots)

    return {"message": "Year schedule set successfully"}


@router.get("/{doctor_id}", response_model=AvailabilityResponse)
async def get_availability(
    doctor_id: str,
    start_date: str = Query(..., description="YYYY-MM-DD"),
    end_date: str = Query(..., description="YYYY-MM-DD"),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    availability = availability_service.get_availability_for_range(calendar_id, start_date, end_date)
    return AvailabilityResponse(availability=availability)


@router.delete("/{doctor_id}")
async def delete_leave(
    doctor_id: str,
    body: DeleteLeaveBody,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    for date_str in body.dates:
        availability_service.delete_leave_block(calendar_id, date_str)
    return {"message": f"Leave removed for {len(body.dates)} day(s)"}


@router.get("/{doctor_id}/week-pattern", response_model=WeeklyAvailabilityResponse)
async def get_week_pattern(
    doctor_id: str,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    weekly = availability_service.get_weekly_availability(calendar_id)
    return WeeklyAvailabilityResponse(weekly=weekly)
