# src/compute/heart_metrics.py
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

async def compute_heart_metrics(repo, user_id: str, day: int, now: int, tz_name: str = "Asia/Kolkata") -> list[dict]:
    """
    Compute daily heart rate metrics aligned with daily_metrics table fields:
    - heart_rate_latest
    - heart_rate_max
    - heart_rate_min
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
    SELECT start_ts, bpm
    FROM heart_rate_points
    WHERE user_id=%s AND start_ts >= %s AND start_ts <= %s
    """
    async with repo.conn.cursor() as cur:
        await cur.execute(q, (user_id, start_utc, end_utc))
        rows = await cur.fetchall()

    if not rows:
        return []

    values = [
        {"ts": int(r["start_ts"].timestamp()), "value": int(r["bpm"])}
        for r in rows
        if r["bpm"] is not None
    ]

    if not values:
        return []

    metrics = []

    # --- Min HR ---
    min_hr = min(values, key=lambda x: x["value"])
    metrics.append({
        "dateYYYYMMDD": day,
        "metric": "heart_rate_min",
        "value": min_hr["value"],
        "unit": "bpm",
        "version": 1,
        "updatedAt": now,
        "extra": {"ts": min_hr["ts"]},
    })

    # --- Max HR ---
    max_hr = max(values, key=lambda x: x["value"])
    metrics.append({
        "dateYYYYMMDD": day,
        "metric": "heart_rate_max",
        "value": max_hr["value"],
        "unit": "bpm",
        "version": 1,
        "updatedAt": now,
        "extra": {"ts": max_hr["ts"]},
    })

    # --- Latest HR ---
    latest = max(values, key=lambda x: x["ts"])
    metrics.append({
        "dateYYYYMMDD": day,
        "metric": "heart_rate_latest",
        "value": latest["value"],
        "unit": "bpm",
        "version": 1,
        "updatedAt": now,
        "extra": {"ts": latest["ts"]},
    })

    # HRR (Heart Rate Recovery) requires exercise session data, not yet ingested.
    # Will be added once workout tracking is implemented.

    return metrics
