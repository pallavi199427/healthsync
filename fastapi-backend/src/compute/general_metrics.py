# spo2_metrics.py
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

async def compute_spo2_metrics(repo, user_id: str, day: int, now: int, tz_name: str = "Asia/Kolkata") -> list[dict]:
    """
    Compute only the latest SpO₂ metric for a given user/day:
    - spo2_value (latest)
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
    SELECT start_ts, percent
    FROM spo2_points
    WHERE user_id=%s
      AND start_ts >= %s AND start_ts <= %s
    ORDER BY start_ts DESC
    LIMIT 1
    """
    async with repo.conn.cursor() as cur:
        await cur.execute(q, (user_id, start_utc, end_utc))
        row = await cur.fetchone()

    if not row or row["percent"] is None:
        return []

    return [{
        "dateYYYYMMDD": day,
        "metric": "spo2",
        "value": float(row["percent"]),
        "unit": "%",
        "version": 1,
        "updatedAt": now,
        "extra": {"ts": int(row["start_ts"].timestamp())},

    }]


# bp_metrics.py

async def compute_bp_metrics(repo, user_id: str, day: int, now: int, tz_name: str = "Asia/Kolkata") -> list[dict]:
    """
    Compute only the latest Blood Pressure metrics for a given user/day:
    - sbp_value (systolic)
    - dbp_value (diastolic)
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
    SELECT start_ts, sbp_mmhg, dbp_mmhg
    FROM bp_points
    WHERE user_id=%s
      AND start_ts >= %s AND start_ts <= %s
    ORDER BY start_ts DESC
    LIMIT 1
    """
    async with repo.conn.cursor() as cur:
        await cur.execute(q, (user_id, start_utc, end_utc))
        row = await cur.fetchone()

    if not row or row["sbp_mmhg"] is None or row["dbp_mmhg"] is None:
        return []

    metrics = [
        {
            "dateYYYYMMDD": day,
            "metric": "systolic_bp",
            "value": float(row["sbp_mmhg"]),
            "unit": "mmHg",
            "version": 1,
            "updatedAt": now,
            "extra": {"ts": int(row["start_ts"].timestamp())},
        },
        {
            "dateYYYYMMDD": day,
            "metric": "diastolic_bp",
            "value": float(row["dbp_mmhg"]),
            "unit": "mmHg",
            "version": 1,
            "updatedAt": now,
            "extra": {"ts": int(row["start_ts"].timestamp())},

        },
    ]

    return metrics
