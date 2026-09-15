from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta

from dateutil import parser as dp
from googleapiclient.errors import HttpError

from psycopg import AsyncConnection

from ..core.google_client import get_google_service, google_retry
from ..core.lock import booking_lock
from ...exceptions import GoogleAPIError, SlotUnavailableError, PastDateError, NotFoundError
from ..utils.time_utils import IST, now_ist, parse_slot_time, format_time, format_date, iso_utc, start_of_day_ist, end_of_day_ist
from ..utils.notifications import AppointmentNotification, notify_booking, notify_reschedule
from ..schemas.appointments import AppointmentItem, UpcomingEventItem
from ..repositories import appointment_repo

logger = logging.getLogger(__name__)


def _build_event_payload(start_dt, end_dt, title, description, patient_id) -> dict:
    return {
        "summary": title,
        "description": description,
        "start": {"dateTime": iso_utc(start_dt), "timeZone": "UTC"},
        "end": {"dateTime": iso_utc(end_dt), "timeZone": "UTC"},
        "transparency": "opaque",
        "extendedProperties": {"private": {"patient_id": patient_id}},
    }


@google_retry
def _check_overlap(service, calendar_id: str, start_dt, end_dt) -> None:
    """Raises SlotUnavailableError if any opaque event overlaps the requested window."""
    result = service.events().list(
        calendarId=calendar_id,
        timeMin=iso_utc(start_dt),
        timeMax=iso_utc(end_dt),
        singleEvents=True,
        fields="items(id,summary,start,end,transparency)",
    ).execute()

    for event in result.get("items", []):
        if event.get("transparency") == "transparent":
            continue
        event_start = dp.isoparse(event["start"]["dateTime"]).astimezone(IST)
        event_end = dp.isoparse(event["end"]["dateTime"]).astimezone(IST)
        if start_dt < event_end and end_dt > event_start:
            raise SlotUnavailableError(
                "The selected time slot is already booked.",
                details={
                    "requested_start": format_time(start_dt),
                    "requested_end": format_time(end_dt),
                    "conflict_event": event.get("summary", "Unknown"),
                },
            )


async def book_appointment(
    calendar_id: str,
    doctor_id: str,
    patient_id: str,
    date_str: str,
    start: str,
    end: str,
    title: str,
    description: str,
    conn: AsyncConnection | None = None,
) -> AppointmentItem:
    """Books with a distributed lock to prevent double-booking race conditions."""
    start_dt = parse_slot_time(date_str, start)
    end_dt = parse_slot_time(date_str, end)

    if start_dt < now_ist():
        raise PastDateError(
            "Appointments cannot be booked in the past.",
            details={"requested": f"{date_str} {start}"},
        )
    if start_dt >= end_dt:
        raise SlotUnavailableError(
            "End time must be after start time.",
            details={"start": start, "end": end},
        )

    async with booking_lock(calendar_id, date_str, start):
        service = get_google_service()
        _check_overlap(service, calendar_id, start_dt, end_dt)

        try:
            created = service.events().insert(
                calendarId=calendar_id,
                body=_build_event_payload(start_dt, end_dt, title, description, patient_id),
            ).execute()
        except HttpError as e:
            raise GoogleAPIError(
                "Failed to create appointment",
                details={"http_status": e.resp.status, "reason": str(e)},
            ) from e

        appointment_id = created["id"]
        logger.info(
            "Appointment booked: id=%s doctor=%s patient=%s %s %s-%s",
            appointment_id, doctor_id, patient_id, date_str, start, end,
        )

    appointment = AppointmentItem(
        appointment_id=appointment_id,
        doctor_id=doctor_id,
        patient_id=patient_id,
        date=date_str,
        start_time=format_time(start_dt),
        end_time=format_time(end_dt),
        title=title,
        description=description,
    )

    if conn is not None:
        try:
            await appointment_repo.upsert_appointment(conn, appointment, calendar_id)
        except Exception as e:
            logger.warning("DB write failed for appointment %s: %s", appointment_id, e)

    await notify_booking(AppointmentNotification(
        appointment_id=appointment_id,
        doctor_id=doctor_id,
        patient_id=patient_id,
        date=date_str,
        start_time=format_time(start_dt),
        end_time=format_time(end_dt),
        title=title,
    ))

    return appointment


@google_retry
def _gcal_cancel(calendar_id: str, appointment_id: str) -> dict:
    """Fetches then deletes the event from Google Calendar. Returns the raw event."""
    service = get_google_service()
    try:
        event = service.events().get(calendarId=calendar_id, eventId=appointment_id).execute()
        service.events().delete(calendarId=calendar_id, eventId=appointment_id).execute()
        logger.info("Appointment cancelled in GCal: id=%s", appointment_id)
        return event
    except HttpError as e:
        if e.resp.status == 404:
            raise NotFoundError(
                f"Appointment '{appointment_id}' not found.",
                details={"appointment_id": appointment_id, "calendar_id": calendar_id},
            ) from e
        raise GoogleAPIError(
            "Failed to cancel appointment",
            details={"appointment_id": appointment_id, "http_status": e.resp.status},
        ) from e


async def cancel_appointment(
    calendar_id: str,
    appointment_id: str,
    conn: AsyncConnection | None = None,
) -> dict:
    """Cancels in Google Calendar then marks cancelled in local DB."""
    event = _gcal_cancel(calendar_id, appointment_id)
    if conn is not None:
        try:
            await appointment_repo.mark_cancelled(conn, appointment_id)
        except Exception as e:
            logger.warning("DB cancel write failed for appointment %s: %s", appointment_id, e)
    return event


async def reschedule_appointment(
    calendar_id: str,
    doctor_id: str,
    appointment_id: str,
    new_date_str: str,
    new_start: str,
    new_end: str,
    conn: AsyncConnection | None = None,
) -> AppointmentItem:
    """Cancels the existing event and books a new one atomically (lock on new slot)."""
    service = get_google_service()

    try:
        old_event = service.events().get(calendarId=calendar_id, eventId=appointment_id).execute()
    except HttpError as e:
        if e.resp.status == 404:
            raise NotFoundError(
                f"Appointment '{appointment_id}' not found.",
                details={"appointment_id": appointment_id},
            ) from e
        raise GoogleAPIError("Failed to fetch appointment", details={"reason": str(e)}) from e

    patient_id = old_event.get("extendedProperties", {}).get("private", {}).get("patient_id", "Unknown")
    title = old_event.get("summary", "Appointment")
    description = old_event.get("description", "")
    old_start_ist = dp.isoparse(old_event["start"]["dateTime"]).astimezone(IST)

    # Create new appointment first — if this fails, old event still exists (safe).
    new_appointment = await book_appointment(
        calendar_id=calendar_id,
        doctor_id=doctor_id,
        patient_id=patient_id,
        date_str=new_date_str,
        start=new_start,
        end=new_end,
        title=title,
        description=description,
        conn=conn,
    )

    # Only delete old event after new booking is confirmed.
    # If delete fails, log a warning — caller still has their new appointment.
    try:
        service.events().delete(calendarId=calendar_id, eventId=appointment_id).execute()
        if conn is not None:
            try:
                await appointment_repo.mark_cancelled(conn, appointment_id)
            except Exception as e:
                logger.warning("DB cancel write failed for old appointment %s: %s", appointment_id, e)
    except Exception as e:
        logger.warning(
            "Reschedule: new appointment %s created but failed to delete old event %s: %s. "
            "Manual cleanup required.",
            new_appointment.appointment_id, appointment_id, e,
        )

    new_start_dt = parse_slot_time(new_date_str, new_start)
    new_end_dt = parse_slot_time(new_date_str, new_end)
    await notify_reschedule(
        AppointmentNotification(
            appointment_id=appointment_id, doctor_id=doctor_id, patient_id=patient_id,
            date=format_date(old_start_ist), start_time=format_time(old_start_ist), end_time="", title=title,
        ),
        AppointmentNotification(
            appointment_id=new_appointment.appointment_id, doctor_id=doctor_id, patient_id=patient_id,
            date=new_date_str, start_time=format_time(new_start_dt), end_time=format_time(new_end_dt), title=title,
        ),
    )

    return new_appointment


async def get_appointment(
    calendar_id: str,
    doctor_id: str,
    appointment_id: str,
    conn: AsyncConnection | None = None,
) -> tuple[AppointmentItem, bool]:
    """
    Returns (AppointmentItem, from_cache).
    Tries Google Calendar first; falls back to local DB if Google is unreachable.
    """
    try:
        @google_retry
        def _fetch():
            service = get_google_service()
            try:
                event = service.events().get(calendarId=calendar_id, eventId=appointment_id).execute()
            except HttpError as e:
                if e.resp.status == 404:
                    raise NotFoundError(
                        f"Appointment '{appointment_id}' not found.",
                        details={"appointment_id": appointment_id, "doctor_id": doctor_id},
                    ) from e
                raise GoogleAPIError("Failed to fetch appointment", details={"reason": str(e)}) from e
            return _event_to_item(event, doctor_id)
        return _fetch(), False
    except GoogleAPIError as e:
        if conn is None:
            raise
        logger.warning("Google Calendar unreachable for get_appointment %s — using local cache", appointment_id)
        cached = await appointment_repo.get_by_event_id(conn, appointment_id, doctor_id)
        if cached is None:
            raise NotFoundError(
                f"Appointment '{appointment_id}' not found.",
                details={"appointment_id": appointment_id, "doctor_id": doctor_id},
            ) from e
        return cached, True


async def list_appointments(
    calendar_id: str,
    doctor_id: str,
    patient_id: str | None = None,
    date_str: str | None = None,
    include_past: bool = False,
    conn: AsyncConnection | None = None,
) -> tuple[list[AppointmentItem], bool]:
    """
    Returns (list[AppointmentItem], from_cache).
    Tries Google Calendar first; falls back to local DB if Google is unreachable.
    """
    try:
        return _list_appointments_gcal(calendar_id, doctor_id, patient_id, date_str, include_past), False
    except GoogleAPIError:
        if conn is None:
            raise
        logger.warning("Google Calendar unreachable for list_appointments doctor=%s — using local cache", doctor_id)
        items = await appointment_repo.list_by_doctor(conn, doctor_id, patient_id, date_str, include_past)
        return items, True


@google_retry
def _list_appointments_gcal(
    calendar_id: str,
    doctor_id: str,
    patient_id: str | None = None,
    date_str: str | None = None,
    include_past: bool = False,
) -> list[AppointmentItem]:
    service = get_google_service()
    now = now_ist()

    if date_str:
        d = datetime.strptime(date_str, "%Y-%m-%d").date()
        time_min = iso_utc(start_of_day_ist(d))
        time_max = iso_utc(end_of_day_ist(d))
    elif include_past:
        time_min = "1970-01-01T00:00:00Z"
        time_max = None
    else:
        time_min = iso_utc(now)
        time_max = None

    items = []
    page_token = None

    try:
        while True:
            kwargs = dict(
                calendarId=calendar_id, timeMin=time_min,
                singleEvents=True, orderBy="startTime", pageToken=page_token,
            )
            if time_max:
                kwargs["timeMax"] = time_max

            result = service.events().list(**kwargs).execute()

            for event in result.get("items", []):
                if event.get("transparency") == "transparent":
                    continue
                ep_patient = event.get("extendedProperties", {}).get("private", {}).get("patient_id")
                if not ep_patient:
                    continue
                if patient_id and ep_patient != patient_id:
                    continue
                items.append(_event_to_item(event, doctor_id))

            page_token = result.get("nextPageToken")
            if not page_token:
                break
    except HttpError as e:
        raise GoogleAPIError(
            "Failed to list appointments",
            details={"calendar_id": calendar_id, "http_status": e.resp.status},
        ) from e

    return items


def _event_to_item(event: dict, doctor_id: str) -> AppointmentItem:
    start_ist = dp.isoparse(event["start"]["dateTime"]).astimezone(IST)
    end_ist = dp.isoparse(event["end"]["dateTime"]).astimezone(IST)
    patient_id = event.get("extendedProperties", {}).get("private", {}).get("patient_id", "Unknown")
    return AppointmentItem(
        appointment_id=event["id"],
        doctor_id=doctor_id,
        patient_id=patient_id,
        date=format_date(start_ist),
        start_time=format_time(start_ist),
        end_time=format_time(end_ist),
        title=event.get("summary", "Appointment"),
        description=event.get("description", ""),
    )


_UPCOMING_MAX_THREADS = 10
_UPCOMING_FUTURE_TIMEOUT_SECONDS = 15


def list_upcoming_events(
    calendars: list[dict],
    hours: int = 0,
    minutes: int = 30,
    max_threads: int = _UPCOMING_MAX_THREADS,
) -> tuple[list[UpcomingEventItem], list[str]]:
    """
    Fetches upcoming events across all doctor calendars in parallel.
    Returns (events, failed_doctor_ids) so callers can surface partial failures.
    """
    now = now_ist()
    time_min = now.isoformat()
    time_max = (now + timedelta(hours=hours, minutes=minutes)).isoformat()
    all_events: list[UpcomingEventItem] = []
    failed_doctor_ids: list[str] = []

    def _fetch(cal: dict) -> list[UpcomingEventItem]:
        service = get_google_service()
        events = []
        page_token = None
        while True:
            result = service.events().list(
                calendarId=cal["calendar_id"],
                timeMin=time_min,
                timeMax=time_max,
                singleEvents=True,
                orderBy="startTime",
                pageToken=page_token,
                fields="items(id,summary,start,end,extendedProperties),nextPageToken",
            ).execute()
            for event in result.get("items", []):
                if event.get("transparency") == "transparent":
                    continue
                start_raw = event["start"].get("dateTime", event["start"].get("date"))
                end_raw = event["end"].get("dateTime", event["end"].get("date"))
                start_ist = dp.isoparse(start_raw).astimezone(IST)
                end_ist = dp.isoparse(end_raw).astimezone(IST)
                patient_id = event.get("extendedProperties", {}).get("private", {}).get("patient_id", "N/A")
                events.append(UpcomingEventItem(
                    calendar_id=cal["calendar_id"],
                    doctor_id=cal.get("doctor_id"),
                    appointment_id=event["id"],
                    start_date=format_date(start_ist),
                    start_time=format_time(start_ist),
                    end_date=format_date(end_ist),
                    end_time=format_time(end_ist),
                    title=event.get("summary", "Appointment"),
                    patient_id=patient_id,
                ))
            page_token = result.get("nextPageToken")
            if not page_token:
                break
        return events

    workers = min(max_threads, _UPCOMING_MAX_THREADS, max(len(calendars), 1))
    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = {executor.submit(_fetch, cal): cal for cal in calendars}
        for future in as_completed(futures, timeout=_UPCOMING_FUTURE_TIMEOUT_SECONDS * len(futures) or 1):
            cal = futures[future]
            try:
                all_events.extend(future.result(timeout=_UPCOMING_FUTURE_TIMEOUT_SECONDS))
            except Exception as e:
                doctor_id = cal.get("doctor_id", cal.get("calendar_id", "unknown"))
                logger.warning("Failed to fetch events for doctor %s: %s", doctor_id, e)
                failed_doctor_ids.append(str(doctor_id))

    return all_events, failed_doctor_ids
