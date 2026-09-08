from __future__ import annotations

from datetime import datetime, date, timezone
from typing import Iterable, Set
from zoneinfo import ZoneInfo
from dateutil.tz import gettz, UTC
from dateutil import parser as dateutil_parser
import logging

from ..settings import settings

logger = logging.getLogger(__name__)

IST = gettz(settings.IST_TIMEZONE)

DEFAULT_TZ = "Asia/Kolkata"


def yyyymmdd_from_ts(ts: int, tz_name: str | None) -> int:
    tz = ZoneInfo(tz_name) if tz_name else timezone.utc
    d = datetime.fromtimestamp(ts, tz)
    return d.year * 10000 + d.month * 100 + d.day


def days_covered(start_ts: int, end_ts: int, tz_name: str | None) -> list[int]:
    if end_ts < start_ts:
        end_ts = start_ts
    tz = ZoneInfo(tz_name) if tz_name else timezone.utc
    s = datetime.fromtimestamp(start_ts, tz).date()
    e = datetime.fromtimestamp(end_ts, tz).date()
    cur = s
    out = []
    while cur <= e:
        out.append(cur.year * 10000 + cur.month * 100 + cur.day)
        cur = cur.fromordinal(cur.toordinal() + 1)
    return out


def merge_days(iterables: Iterable[Iterable[int]]) -> Set[int]:
    out: Set[int] = set()
    for it in iterables:
        out.update(it)
    return out


async def resolve_user_tz(repo, user_id: str) -> str:
    try:
        tz_name = await repo.get_user_timezone(user_id)
        if tz_name:
            ZoneInfo(tz_name)
            return tz_name
    except (KeyError, Exception):
        logger.warning("Invalid or unavailable timezone for user=%s, using default", user_id)
    return DEFAULT_TZ


def to_ist(dt: datetime) -> datetime:
    """Convert any timezone-aware datetime to IST."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(IST)


def to_utc(dt: datetime) -> datetime:
    """Convert any timezone-aware datetime to UTC."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    return dt.astimezone(UTC)


def now_ist() -> datetime:
    """Current time in IST."""
    return datetime.now(IST)


def parse_slot_time(date_str: str, time_str: str) -> datetime:
    """
    Parse a date string (YYYY-MM-DD) and time string (hh:MM AM/PM)
    into a timezone-aware IST datetime.

    Examples:
        parse_slot_time("2025-04-28", "02:00 PM") → datetime(2025, 4, 28, 14, 0, tzinfo=IST)
        parse_slot_time("2025-04-28", "2025-04-28T14:00:00+05:30") → same (ISO passthrough)
    """
    if "T" in time_str:
        dt = dateutil_parser.isoparse(time_str)
        return dt.astimezone(IST)
    combined = f"{date_str} {time_str}"
    dt = datetime.strptime(combined, "%Y-%m-%d %I:%M %p")
    return dt.replace(tzinfo=IST)


def format_time(dt: datetime) -> str:
    """Format a datetime to 'hh:MM AM/PM' string in IST."""
    return to_ist(dt).strftime("%I:%M %p")


def format_date(dt: datetime) -> str:
    """Format a datetime to 'YYYY-MM-DD' string in IST."""
    return to_ist(dt).strftime("%Y-%m-%d")


def start_of_day_ist(d: date) -> datetime:
    """Returns midnight IST for a given date."""
    return datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=IST)


def end_of_day_ist(d: date) -> datetime:
    """Returns 23:59:59 IST for a given date."""
    return datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=IST)


def iso_utc(dt: datetime) -> str:
    """Returns UTC ISO 8601 string suitable for Google Calendar API."""
    return to_utc(dt).isoformat()
