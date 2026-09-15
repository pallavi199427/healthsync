from __future__ import annotations

import logging
from datetime import datetime, timedelta, date

from dateutil import parser as dp

from ..core.google_client import get_google_service, google_retry
from ...exceptions import GoogleAPIError
from ..utils.time_utils import IST, now_ist, format_time, iso_utc
from ..schemas.appointments import SlotResponse, TimeSlot

logger = logging.getLogger(__name__)

_WORKING_HOUR_START = 9
_WORKING_HOUR_END = 18


@google_retry
def get_free_slots(
    calendar_id: str,
    query_date: date | None = None,
    duration_minutes: int = 60,
    days_ahead: int = 7,
) -> list[SlotResponse]:
    """
    Returns available appointment slots for a doctor.

    1. Query freebusy API for busy periods
    2. Read transparent 'Available Slot' events for open windows
    3. Return slots within open windows that are not busy

    Returns no slots for days where the doctor has not configured availability.
    """
    service = get_google_service()
    now = now_ist()

    if query_date:
        start_dt = datetime(query_date.year, query_date.month, query_date.day, 0, 0, tzinfo=IST)
        end_dt = start_dt + timedelta(days=1)
    else:
        start_dt = now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        end_dt = start_dt + timedelta(days=days_ahead)

    time_min = iso_utc(start_dt)
    time_max = iso_utc(end_dt)

    try:
        freebusy_result = service.freebusy().query(body={
            "timeMin": time_min,
            "timeMax": time_max,
            "items": [{"id": calendar_id}],
        }).execute()
    except Exception as e:
        raise GoogleAPIError(
            "Failed to query freebusy data",
            details={"calendar_id": calendar_id, "reason": str(e)},
        ) from e

    busy_slots = freebusy_result.get("calendars", {}).get(calendar_id, {}).get("busy", [])
    busy_ranges = [
        (dp.isoparse(b["start"]).astimezone(IST), dp.isoparse(b["end"]).astimezone(IST))
        for b in busy_slots
    ]

    available_windows = _get_available_windows(service, calendar_id, time_min, time_max)

    result: list[SlotResponse] = []
    current_day = start_dt.date()
    end_day = end_dt.date()

    while current_day < end_day:
        day_slots = _compute_day_slots(current_day, available_windows, busy_ranges, duration_minutes, now)
        if day_slots:
            result.append(SlotResponse(date=current_day.strftime("%Y-%m-%d"), slots=day_slots))
        current_day += timedelta(days=1)

    return result


def _get_available_windows(service, calendar_id: str, time_min: str, time_max: str) -> list[tuple]:
    windows = []
    page_token = None

    while True:
        result = service.events().list(
            calendarId=calendar_id,
            timeMin=time_min,
            timeMax=time_max,
            singleEvents=True,
            orderBy="startTime",
            pageToken=page_token,
        ).execute()

        for event in result.get("items", []):
            if event.get("transparency") == "transparent":
                start_raw = event["start"].get("dateTime")
                end_raw = event["end"].get("dateTime")
                if start_raw and end_raw:
                    windows.append((
                        dp.isoparse(start_raw).astimezone(IST),
                        dp.isoparse(end_raw).astimezone(IST),
                    ))

        page_token = result.get("nextPageToken")
        if not page_token:
            break

    return windows


def _compute_day_slots(
    day: date,
    available_windows: list[tuple],
    busy_ranges: list[tuple],
    duration_minutes: int,
    now: datetime,
) -> list[TimeSlot]:
    day_windows = [(s, e) for s, e in available_windows if s.date() == day]

    if not day_windows:
        day_start = datetime(day.year, day.month, day.day, _WORKING_HOUR_START, 0, tzinfo=IST)
        day_end = datetime(day.year, day.month, day.day, _WORKING_HOUR_END, 0, tzinfo=IST)
        day_windows = [(day_start, day_end)]

    free_slots = []
    for window_start, window_end in day_windows:
        current = window_start
        while current + timedelta(minutes=duration_minutes) <= window_end:
            slot_end = current + timedelta(minutes=duration_minutes)
            if slot_end <= now:
                current = slot_end
                continue
            is_busy = any(
                bs < slot_end and be > current
                for bs, be in busy_ranges
            )
            if not is_busy:
                free_slots.append(TimeSlot(start=format_time(current), end=format_time(slot_end)))
            current = slot_end

    return free_slots
