from __future__ import annotations

from datetime import date
from typing import Optional, Union
from pydantic import BaseModel, field_validator


class TimeSlotInput(BaseModel):
    start: str
    end: str
    duration: Optional[int] = 60


class DayAvailabilityInput(BaseModel):
    date: str
    available_slots: Union[list[TimeSlotInput], str]

    @field_validator("date")
    @classmethod
    def validate_date_format(cls, v: str) -> str:
        from datetime import datetime
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except ValueError as e:
            raise ValueError("date must be in YYYY-MM-DD format") from e
        return v


class SetAvailabilityBody(BaseModel):
    doctor_id: str
    availability: list[DayAvailabilityInput]


class WeekDaySlot(BaseModel):
    start: str
    end: str


class WeekPatternDay(BaseModel):
    day: str
    slots: list[WeekDaySlot]

    @field_validator("day")
    @classmethod
    def validate_day(cls, v: str) -> str:
        valid = {"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"}
        if v.lower() not in valid:
            raise ValueError(f"day must be one of: {', '.join(sorted(valid))}")
        return v.lower()


class WeekPatternBody(BaseModel):
    doctor_id: str
    week_pattern: list[WeekPatternDay]
    start_date: date
    end_date: date


class YearScheduleEntry(BaseModel):
    date: str
    available_slots: Union[list[TimeSlotInput], str]

    @field_validator("date")
    @classmethod
    def validate_date_format(cls, v: str) -> str:
        from datetime import datetime
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except ValueError as e:
            raise ValueError("date must be in YYYY-MM-DD format") from e
        return v


class YearScheduleBody(BaseModel):
    doctor_id: str
    availability_data: list[YearScheduleEntry]


class AvailabilitySlot(BaseModel):
    start: str
    end: str


class DayAvailabilityResponse(BaseModel):
    date: str
    available_slots: list[AvailabilitySlot]


class AvailabilityResponse(BaseModel):
    ok: bool = True
    doctor_id: str
    availability: list[DayAvailabilityResponse]


class WeeklyAvailabilityDay(BaseModel):
    day: str
    available_slots: list[AvailabilitySlot]


class WeeklyAvailabilityResponse(BaseModel):
    ok: bool = True
    doctor_id: str
    week_pattern: list[WeeklyAvailabilityDay]


class CreateCalendarBody(BaseModel):
    doctor_id: str


class CreateCalendarResponse(BaseModel):
    ok: bool = True
    doctor_id: str
    calendar_id: str
    message: str
