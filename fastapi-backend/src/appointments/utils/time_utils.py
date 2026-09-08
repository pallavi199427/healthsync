from __future__ import annotations

from datetime import datetime, date
from dateutil.tz import gettz, UTC
from dateutil import parser as dateutil_parser

from ..config import config

IST = gettz(config.ist_timezone)


def to_ist(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(IST)


def to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    return dt.astimezone(UTC)


def now_ist() -> datetime:
    return datetime.now(IST)


def parse_slot_time(date_str: str, time_str: str) -> datetime:
    """
    Parses date + time into a timezone-aware IST datetime.
    Accepts "hh:MM AM/PM" or full ISO string passthrough.
    """
    if "T" in time_str:
        return dateutil_parser.isoparse(time_str).astimezone(IST)
    dt = datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %I:%M %p")
    return dt.replace(tzinfo=IST)


def format_time(dt: datetime) -> str:
    return to_ist(dt).strftime("%I:%M %p")


def format_date(dt: datetime) -> str:
    return to_ist(dt).strftime("%Y-%m-%d")


def start_of_day_ist(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=IST)


def end_of_day_ist(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=IST)


def iso_utc(dt: datetime) -> str:
    """UTC ISO 8601 string for Google Calendar API."""
    return to_utc(dt).isoformat()
