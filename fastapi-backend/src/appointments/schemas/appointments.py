from __future__ import annotations

from datetime import date
from typing import Optional
from pydantic import BaseModel, field_validator


class BookAppointmentBody(BaseModel):
    doctor_id: str
    patient_id: str
    date: date
    start: str      # "02:00 PM"
    end: str        # "03:00 PM"
    title: str
    description: str
    idempotency_key: Optional[str] = None

    @field_validator("start", "end")
    @classmethod
    def validate_time_format(cls, v: str) -> str:
        import re
        if not re.match(r"^\d{1,2}:\d{2} (AM|PM)$", v.strip()):
            raise ValueError("Time must be in format 'hh:MM AM/PM', e.g. '02:00 PM'")
        return v.strip()

    @field_validator("doctor_id", "patient_id", "title", "description")
    @classmethod
    def not_empty(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Field cannot be empty")
        return v.strip()


class RescheduleAppointmentBody(BaseModel):
    date: date
    start: str
    end: str

    @field_validator("start", "end")
    @classmethod
    def validate_time_format(cls, v: str) -> str:
        import re
        if not re.match(r"^\d{1,2}:\d{2} (AM|PM)$", v.strip()):
            raise ValueError("Time must be in format 'hh:MM AM/PM', e.g. '02:00 PM'")
        return v.strip()


class TimeSlot(BaseModel):
    start: str
    end: str


class SlotResponse(BaseModel):
    date: str
    slots: list[TimeSlot]


class FreeSlotsResponse(BaseModel):
    ok: bool = True
    free_slots: list[SlotResponse]


class AppointmentResponse(BaseModel):
    ok: bool = True
    appointment_id: str
    doctor_id: str
    patient_id: str
    date: str
    start_time: str
    end_time: str
    title: str
    status: str     # "confirmed" | "cancelled"
    message: str


class AppointmentItem(BaseModel):
    appointment_id: str
    doctor_id: str
    patient_id: str
    date: str
    start_time: str
    end_time: str
    title: str
    description: str


class AppointmentsListResponse(BaseModel):
    ok: bool = True
    appointments: list[AppointmentItem]
    total: int


class UpcomingEventItem(BaseModel):
    calendar_id: str
    doctor_id: Optional[str]
    appointment_id: str
    start_date: str
    start_time: str
    end_date: str
    end_time: str
    title: str
    patient_id: str


class UpcomingEventsResponse(BaseModel):
    ok: bool = True
    events: list[UpcomingEventItem]
    total: int
    message: str
    failed_calendars: list[str] = []
