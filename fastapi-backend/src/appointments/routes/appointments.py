from __future__ import annotations

import json
import logging
from typing import Optional

from fastapi import APIRouter, Depends, Query
from ...constants import api_path
from fastapi.responses import JSONResponse
from psycopg import AsyncConnection

from ...db import get_db
from ...routes.deps import require_staff_actor
from ..core.lock import get_redis
from ..repositories.doctor_repo import get_calendar_id
from ..schemas.appointments import (
    BookAppointmentBody,
    RescheduleAppointmentBody,
    AppointmentResponse,
    AppointmentsListResponse,
    FreeSlotsResponse,
)
from ..services import appointment_service, slot_service
from ...exceptions import ValidationError

router = APIRouter(prefix=api_path("appointments"), tags=["appointments"])
logger = logging.getLogger(__name__)


@router.get("/slots", response_model=FreeSlotsResponse)
async def get_free_slots(
    doctor_id: str = Query(...),
    date: Optional[str] = Query(None, description="YYYY-MM-DD. Defaults to next 7 days."),
    duration: int = Query(60, ge=15, le=480, description="Slot duration in minutes"),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    query_date = None
    if date:
        from datetime import datetime
        try:
            query_date = datetime.strptime(date, "%Y-%m-%d").date()
        except ValueError as e:
            raise ValidationError("date must be in YYYY-MM-DD format.") from e

    calendar_id = await get_calendar_id(doctor_id, conn)
    free_slots = slot_service.get_free_slots(
        calendar_id=calendar_id, query_date=query_date, duration_minutes=duration,
    )
    return FreeSlotsResponse(free_slots=free_slots)


@router.post("", response_model=AppointmentResponse, status_code=201)
async def book_appointment(
    body: BookAppointmentBody,
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    idem_key = f"idem:{body.idempotency_key}" if body.idempotency_key else None

    if idem_key:
        redis = get_redis()
        cached = await redis.get(idem_key)
        if cached:
            return AppointmentResponse(**json.loads(cached))

    calendar_id = await get_calendar_id(body.doctor_id, conn)
    appt = await appointment_service.book_appointment(
        calendar_id=calendar_id,
        doctor_id=body.doctor_id,
        patient_id=body.patient_id,
        date_str=body.date.strftime("%Y-%m-%d"),
        start=body.start,
        end=body.end,
        title=body.title,
        description=body.description,
        conn=conn,
    )
    response = AppointmentResponse(
        appointment_id=appt.appointment_id, doctor_id=appt.doctor_id,
        patient_id=appt.patient_id, date=appt.date,
        start_time=appt.start_time, end_time=appt.end_time,
        title=appt.title, status="confirmed",
        message="Your appointment has been successfully booked.",
    )

    if idem_key:
        redis = get_redis()
        await redis.set(idem_key, response.model_dump_json(), ex=300)

    return response


@router.get("", response_model=AppointmentsListResponse)
async def list_appointments(
    doctor_id: str = Query(...),
    patient_id: Optional[str] = Query(None),
    date: Optional[str] = Query(None),
    include_past: bool = Query(False),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    if date:
        from datetime import datetime
        try:
            datetime.strptime(date, "%Y-%m-%d")
        except ValueError as e:
            raise ValidationError("date must be in YYYY-MM-DD format.") from e

    calendar_id = await get_calendar_id(doctor_id, conn)
    appointments, from_cache = await appointment_service.list_appointments(
        calendar_id=calendar_id, doctor_id=doctor_id,
        patient_id=patient_id, date_str=date, include_past=include_past,
        conn=conn,
    )
    body = AppointmentsListResponse(appointments=appointments, total=len(appointments))
    if from_cache:
        return JSONResponse(
            content=body.model_dump(),
            headers={"X-Data-Source": "local-cache"},
        )
    return body


@router.get("/{appointment_id}", response_model=AppointmentResponse)
async def get_appointment(
    appointment_id: str,
    doctor_id: str = Query(...),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    appt, from_cache = await appointment_service.get_appointment(
        calendar_id=calendar_id, doctor_id=doctor_id, appointment_id=appointment_id,
        conn=conn,
    )
    body = AppointmentResponse(
        appointment_id=appt.appointment_id, doctor_id=appt.doctor_id,
        patient_id=appt.patient_id, date=appt.date,
        start_time=appt.start_time, end_time=appt.end_time,
        title=appt.title, status="confirmed",
        message="Appointment retrieved successfully.",
    )
    if from_cache:
        return JSONResponse(
            content=body.model_dump(),
            headers={"X-Data-Source": "local-cache"},
        )
    return body


@router.delete("/{appointment_id}", status_code=200)
async def cancel_appointment(
    appointment_id: str,
    doctor_id: str = Query(...),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    event = await appointment_service.cancel_appointment(
        calendar_id=calendar_id, appointment_id=appointment_id, conn=conn,
    )

    from dateutil import parser as dp
    from ..utils.time_utils import IST, format_time, format_date
    from ..utils.notifications import AppointmentNotification, notify_cancellation
    start_ist = dp.isoparse(event["start"]["dateTime"]).astimezone(IST)
    patient_id = event.get("extendedProperties", {}).get("private", {}).get("patient_id", "Unknown")
    await notify_cancellation(AppointmentNotification(
        appointment_id=appointment_id, doctor_id=doctor_id, patient_id=patient_id,
        date=format_date(start_ist), start_time=format_time(start_ist), end_time="",
        title=event.get("summary", ""),
    ))

    return {"ok": True, "appointment_id": appointment_id, "message": "Appointment cancelled successfully."}


@router.put("/{appointment_id}/reschedule", response_model=AppointmentResponse)
async def reschedule_appointment(
    appointment_id: str,
    body: RescheduleAppointmentBody,
    doctor_id: str = Query(...),
    actor: str = Depends(require_staff_actor),
    conn: AsyncConnection = Depends(get_db),
):
    calendar_id = await get_calendar_id(doctor_id, conn)
    appt = await appointment_service.reschedule_appointment(
        calendar_id=calendar_id, doctor_id=doctor_id, appointment_id=appointment_id,
        new_date_str=body.date.strftime("%Y-%m-%d"), new_start=body.start, new_end=body.end,
        conn=conn,
    )
    return AppointmentResponse(
        appointment_id=appt.appointment_id, doctor_id=appt.doctor_id,
        patient_id=appt.patient_id, date=appt.date,
        start_time=appt.start_time, end_time=appt.end_time,
        title=appt.title, status="confirmed",
        message="Appointment rescheduled successfully.",
    )
