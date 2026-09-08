from __future__ import annotations

import logging
from datetime import datetime, timedelta

from ..core.google_client import get_google_service, google_retry
from ...exceptions import GoogleAPIError
from ..utils.time_utils import IST, parse_slot_time, start_of_day_ist, end_of_day_ist, format_time, iso_utc
from ..schemas.availability import (
    TimeSlotInput,
    WeekPatternDay,
    DayAvailabilityResponse,
    AvailabilitySlot,
    WeeklyAvailabilityDay,
)

logger = logging.getLogger(__name__)

_AVAILABLE_SLOT_SUMMARY = "Available Slot"
_UNAVAILABLE_SUMMARY = "Unavailable"
DAYS_MAP = {
    "sunday": "SU", "monday": "MO", "tuesday": "TU",
    "wednesday": "WE", "thursday": "TH", "friday": "FR", "saturday": "SA",
}


def _make_transparent_event(start_iso: str, end_iso: str, duration_minutes: int) -> dict:
    return {
        "summary": _AVAILABLE_SLOT_SUMMARY,
        "description": f"Available slot ({duration_minutes} min)",
        "start": {"dateTime": start_iso, "timeZone": "UTC"},
        "end": {"dateTime": end_iso, "timeZone": "UTC"},
        "transparency": "transparent",
    }


@google_retry
def _delete_existing_availability(calendar_id: str, date_str: str) -> None:
    """Clears all Available Slot events for a given date before re-setting."""
    service = get_google_service()
    day = datetime.strptime(date_str, "%Y-%m-%d").date()
    time_min = iso_utc(start_of_day_ist(day))
    time_max = iso_utc(end_of_day_ist(day))
    page_token = None

    while True:
        result = service.events().list(
            calendarId=calendar_id,
            timeMin=time_min,
            timeMax=time_max,
            singleEvents=True,
            pageToken=page_token,
            fields="items(id,summary),nextPageToken",
        ).execute()

        for event in result.get("items", []):
            if event.get("summary") == _AVAILABLE_SLOT_SUMMARY:
                service.events().delete(calendarId=calendar_id, eventId=event["id"]).execute()

        page_token = result.get("nextPageToken")
        if not page_token:
            break


@google_retry
def delete_leave_block(calendar_id: str, date_str: str) -> None:
    """Removes Unavailable blocks for a given date (cancels a previously marked leave day)."""
    service = get_google_service()
    day = datetime.strptime(date_str, "%Y-%m-%d").date()
    time_min = iso_utc(start_of_day_ist(day))
    time_max = iso_utc(end_of_day_ist(day))
    page_token = None

    while True:
        result = service.events().list(
            calendarId=calendar_id,
            timeMin=time_min,
            timeMax=time_max,
            singleEvents=True,
            pageToken=page_token,
            fields="items(id,summary),nextPageToken",
        ).execute()

        for event in result.get("items", []):
            if event.get("summary") == _UNAVAILABLE_SUMMARY:
                service.events().delete(calendarId=calendar_id, eventId=event["id"]).execute()

        page_token = result.get("nextPageToken")
        if not page_token:
            break

    logger.info("Leave block removed: calendar_id=%s date=%s", calendar_id, date_str)


@google_retry
def set_availability(calendar_id: str, date_str: str, slots: list[TimeSlotInput]) -> None:
    """Sets availability for a specific date. Clears existing slots first (upsert)."""
    service = get_google_service()
    _delete_existing_availability(calendar_id, date_str)

    for slot in slots:
        duration = slot.duration or 60
        start_dt = parse_slot_time(date_str, slot.start)
        end_dt = parse_slot_time(date_str, slot.end)
        current = start_dt

        while current < end_dt:
            next_slot = current + timedelta(minutes=duration)
            if next_slot > end_dt:
                break
            service.events().insert(
                calendarId=calendar_id,
                body=_make_transparent_event(iso_utc(current), iso_utc(next_slot), duration),
            ).execute()
            current = next_slot

    logger.info("Availability set: calendar_id=%s date=%s slots=%d", calendar_id, date_str, len(slots))


@google_retry
def set_full_day_unavailable(calendar_id: str, date_str: str) -> None:
    """Marks an entire day as unavailable by clearing slots and creating an opaque block."""
    service = get_google_service()
    _delete_existing_availability(calendar_id, date_str)

    day = datetime.strptime(date_str, "%Y-%m-%d").date()
    event = {
        "summary": _UNAVAILABLE_SUMMARY,
        "description": "Doctor unavailable",
        "start": {"dateTime": iso_utc(start_of_day_ist(day)), "timeZone": "UTC"},
        "end": {"dateTime": iso_utc(end_of_day_ist(day)), "timeZone": "UTC"},
        "transparency": "opaque",
    }
    service.events().insert(calendarId=calendar_id, body=event).execute()
    logger.info("Full day unavailable: calendar_id=%s date=%s", calendar_id, date_str)


@google_retry
def set_week_pattern(
    calendar_id: str,
    week_pattern: list[WeekPatternDay],
    start_date: str,
    end_date: str,
) -> None:
    """Creates recurring weekly RRULE events for each day+slot in the pattern."""
    service = get_google_service()

    for day_pattern in week_pattern:
        day_code = DAYS_MAP[day_pattern.day]
        start_dt = datetime.strptime(start_date, "%Y-%m-%d")
        target_weekday = list(DAYS_MAP.keys()).index(day_pattern.day)
        python_target = (target_weekday - 1) % 7
        days_ahead = (python_target - start_dt.weekday()) % 7
        first_occurrence = start_dt + timedelta(days=days_ahead)
        until_str = datetime.strptime(end_date, "%Y-%m-%d").strftime("%Y%m%dT235959Z")

        for slot in day_pattern.slots:
            first_start = parse_slot_time(first_occurrence.strftime("%Y-%m-%d"), slot.start)
            first_end = parse_slot_time(first_occurrence.strftime("%Y-%m-%d"), slot.end)
            event = {
                "summary": _AVAILABLE_SLOT_SUMMARY,
                "description": f"Weekly availability — {day_pattern.day}",
                "start": {"dateTime": iso_utc(first_start), "timeZone": "UTC"},
                "end": {"dateTime": iso_utc(first_end), "timeZone": "UTC"},
                "transparency": "transparent",
                "recurrence": [f"RRULE:FREQ=WEEKLY;BYDAY={day_code};UNTIL={until_str}"],
            }
            service.events().insert(calendarId=calendar_id, body=event).execute()

    logger.info("Week pattern set: calendar_id=%s days=%s", calendar_id, [d.day for d in week_pattern])


@google_retry
def get_availability_for_range(
    calendar_id: str, start_date: str, end_date: str
) -> list[DayAvailabilityResponse]:
    """Returns transparent events grouped by date for the given range."""
    from dateutil import parser as dp
    service = get_google_service()
    start = datetime.strptime(start_date, "%Y-%m-%d").date()
    end = datetime.strptime(end_date, "%Y-%m-%d").date()

    time_min = iso_utc(start_of_day_ist(start))
    time_max = iso_utc(end_of_day_ist(end))

    daily: dict[str, list[AvailabilitySlot]] = {}
    current = start
    while current <= end:
        daily[current.strftime("%Y-%m-%d")] = []
        current += timedelta(days=1)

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
            if event.get("transparency") != "transparent":
                continue
            start_raw = event["start"].get("dateTime")
            end_raw = event["end"].get("dateTime")
            if not start_raw or not end_raw:
                continue
            start_ist = dp.isoparse(start_raw).astimezone(IST)
            end_ist = dp.isoparse(end_raw).astimezone(IST)
            date_key = start_ist.strftime("%Y-%m-%d")
            if date_key in daily:
                slot = AvailabilitySlot(start=format_time(start_ist), end=format_time(end_ist))
                if slot not in daily[date_key]:
                    daily[date_key].append(slot)

        page_token = result.get("nextPageToken")
        if not page_token:
            break

    return [DayAvailabilityResponse(date=d, available_slots=slots) for d, slots in daily.items()]


@google_retry
def get_weekly_availability(calendar_id: str) -> list[WeeklyAvailabilityDay]:
    """Returns the recurring weekly pattern by reading RRULE transparent events."""
    from dateutil import parser as dp
    service = get_google_service()
    now = datetime.utcnow().isoformat() + "Z"

    result = service.events().list(
        calendarId=calendar_id,
        timeMin=now,
        maxResults=2500,
        singleEvents=False,
    ).execute()

    weekly: dict[str, list[AvailabilitySlot]] = {d: [] for d in DAYS_MAP}

    for event in result.get("items", []):
        if not event.get("recurrence"):
            continue
        start_raw = event.get("start", {}).get("dateTime", "")
        end_raw = event.get("end", {}).get("dateTime", "")
        if not start_raw or not end_raw:
            continue
        start_ist = dp.isoparse(start_raw).astimezone(IST)
        end_ist = dp.isoparse(end_raw).astimezone(IST)
        day_name = start_ist.strftime("%A").lower()
        if day_name in weekly:
            slot = AvailabilitySlot(start=format_time(start_ist), end=format_time(end_ist))
            if slot not in weekly[day_name]:
                weekly[day_name].append(slot)

    return [WeeklyAvailabilityDay(day=day, available_slots=slots) for day, slots in weekly.items()]
