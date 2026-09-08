import psycopg
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

async def compute_sleep_metrics(repo, user_id, day, now, tz_name: str = "Asia/Kolkata"):
    """
    Compute sleep metrics for a given user/day.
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

    query = """
        SELECT stage,
               SUM(EXTRACT(EPOCH FROM (end_ts - start_ts)) / 60.0) AS minutes
        FROM sleep_segments
        WHERE user_id = %s
          AND start_ts >= %s AND start_ts <= %s
        GROUP BY stage
    """

    # Use repo.conn (psycopg connection) as in your other methods
    async with repo.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        await cur.execute(query, (user_id, start_utc, end_utc))
        rows = await cur.fetchall()

    # initialize
    deep_minutes = 0
    light_minutes = 0
    rem_minutes = 0
    asleep_minutes = 0
    in_bed_minutes = 0

    for row in rows:
        stage = row["stage"]
        minutes = row["minutes"] or 0

        if stage == "deep":
            deep_minutes = int(minutes)
        elif stage == "light":
            light_minutes = int(minutes)
        elif stage == "rem":
            rem_minutes = int(minutes)
        elif stage == "asleep":
            asleep_minutes = int(minutes)
        elif stage == "in_bed":
            in_bed_minutes = int(minutes)

    total_minutes = deep_minutes + light_minutes + rem_minutes
    sleep_score = min(100, int((total_minutes / 480) * 100))  # normalize out of 8h

    metrics = [
        {"dateYYYYMMDD": day, "metric": "sleep_total_minutes", "value": total_minutes, "version": 1, "updatedAt": now},
        {"dateYYYYMMDD": day, "metric": "sleep_deep_minutes", "value": deep_minutes, "version": 1, "updatedAt": now},
        {"dateYYYYMMDD": day, "metric": "sleep_light_minutes", "value": light_minutes, "version": 1, "updatedAt": now},
        {"dateYYYYMMDD": day, "metric": "sleep_rem_minutes", "value": rem_minutes, "version": 1, "updatedAt": now},
        {"dateYYYYMMDD": day, "metric": "sleep_score", "value": sleep_score, "version": 1, "updatedAt": now},
    ]

    return metrics
