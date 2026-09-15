from __future__ import annotations

import logging

from googleapiclient.errors import HttpError

from ..core.google_client import get_google_service, google_retry
from ...exceptions import GoogleAPIError, CalendarNotFoundError
from ..config import config

logger = logging.getLogger(__name__)


@google_retry
def create_calendar(doctor_id: str) -> str:
    """Creates a new Google Calendar for a doctor. Returns the calendar_id."""
    service = get_google_service()
    body = {
        "summary": f"Doctor {doctor_id} Appointments",
        "description": f"Appointment calendar for doctor {doctor_id}",
        "timeZone": config.ist_timezone,
    }
    try:
        result = service.calendars().insert(body=body).execute()
        calendar_id = result["id"]
        logger.info("Calendar created: doctor_id=%s calendar_id=%s", doctor_id, calendar_id)
        return calendar_id
    except HttpError as e:
        raise GoogleAPIError(
            f"Failed to create calendar for doctor '{doctor_id}'",
            details={"http_status": e.resp.status, "reason": str(e)},
        ) from e


@google_retry
def delete_all_events(calendar_id: str) -> int:
    """
    Deletes all events from a calendar using pagination.
    Returns count of deleted events.
    """
    service = get_google_service()
    deleted = 0
    page_token = None

    try:
        while True:
            result = service.events().list(
                calendarId=calendar_id,
                singleEvents=True,
                pageToken=page_token,
                fields="items(id),nextPageToken",
            ).execute()

            for event in result.get("items", []):
                service.events().delete(calendarId=calendar_id, eventId=event["id"]).execute()
                deleted += 1

            page_token = result.get("nextPageToken")
            if not page_token:
                break

        logger.info("Deleted %d events from calendar_id=%s", deleted, calendar_id)
        return deleted

    except HttpError as e:
        if e.resp.status == 404:
            raise CalendarNotFoundError(
                f"Calendar not found: {calendar_id}",
                details={"calendar_id": calendar_id},
            ) from e
        raise GoogleAPIError(
            "Failed to delete calendar events",
            details={"calendar_id": calendar_id, "http_status": e.resp.status},
        ) from e
