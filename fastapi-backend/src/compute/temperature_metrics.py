# temperature_metrics.py
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

async def compute_temperature_metrics(repo, user_id: str, day: int, now: int, tz_name: str = "Asia/Kolkata") -> list[dict]:
    """
    Compute only the latest body temperature metric for a given user/day:
    - temperature (latest)
    """
    tz = ZoneInfo(tz_name)

    # Convert day (YYYYMMDD) to IST date range, then to UTC for query
    year = day // 10000
    month = (day % 10000) // 100
    day_num = day % 100

    day_start_ist = datetime(year, month, day_num, 0, 0, 0, tzinfo=tz)
    day_end_ist = datetime(year, month, day_num, 23, 59, 59, 999999, tzinfo=tz)
    start_utc = day_start_ist.astimezone(timezone.utc)
    end_utc = day_end_ist.astimezone(timezone.utc)

    q = """
    SELECT start_ts, celsius
    FROM body_temperature_points
    WHERE user_id=%s
      AND start_ts >= %s AND start_ts <= %s
    ORDER BY start_ts DESC
    LIMIT 1
    """
    async with repo.conn.cursor() as cur:
        await cur.execute(q, (user_id, start_utc, end_utc))
        row = await cur.fetchone()

    if not row or row["celsius"] is None:
        return []

    return [{
        "dateYYYYMMDD": day,
        "metric": "temperature",
        "value": float(row["celsius"]),
        "unit": "°C",
        "version": 1,
        "updatedAt": now,
        "extra": {"ts": int(row["start_ts"].timestamp())},
    }]
