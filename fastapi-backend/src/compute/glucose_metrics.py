from datetime import datetime, timezone
from statistics import mean, stdev
from zoneinfo import ZoneInfo

async def compute_glucose_metrics(repo, user_id: str, day: int, now, tz_name: str = "Asia/Kolkata") -> list[dict]:
    """
    Compute glucose metrics for a given user/day:
    - glucose_high
    - glucose_low
    - fbs_value
    - ehba1c_value
    - gss_day
    - gss_night
    - glucose_value (latest)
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
    SELECT ts, mgdl
    FROM cgm_points
    WHERE user_id=%s AND ts >= %s AND ts <= %s
    """
    async with repo.conn.cursor() as cur:
        await cur.execute(q, (user_id, start_utc, end_utc))
        rows = await cur.fetchall()

    # Convert timestamps to ISO 8601 strings
    values = [
        {"ts": r["ts"].isoformat(), "value": float(r["mgdl"])}
        for r in rows if r["mgdl"] is not None
    ]
    if not values:
        return []

    # Ensure updatedAt is always ISO string
    if isinstance(now, datetime):
        updated_at = now.isoformat()
    else:
        updated_at = datetime.fromtimestamp(now, tz=timezone.utc).isoformat()

    def make_metric(metric: str, value, unit: str, extra: dict | None = None):
        metric_dict = {
            "dateYYYYMMDD": day,
            "metric": metric,
            "value": value,
            "unit": unit,
            "version": 1,
            "updatedAt": updated_at,
        }
        if extra:
            metric_dict["extra"] = extra
        return metric_dict

    # min/max glucose
    min_val = min(values, key=lambda x: x["value"])
    max_val = max(values, key=lambda x: x["value"])

    metrics = [
        make_metric("glucose_low",
                    {"value": min_val["value"], "timestamp": min_val["ts"]},
                    "mg/dL"),
        make_metric("glucose_high",
                    {"value": max_val["value"], "timestamp": max_val["ts"]},
                    "mg/dL"),
    ]

    # FBS (between 5–8 AM in IST timezone)
    fbs_candidates = []
    for v in values:
        ts_utc = datetime.fromisoformat(v["ts"])
        ts_ist = ts_utc.astimezone(tz)  # Convert to IST
        if 5 <= ts_ist.hour < 8:
            fbs_candidates.append(v)

    if fbs_candidates:
        fbs_val = min(fbs_candidates, key=lambda x: x["ts"])
        metrics.append(
            make_metric("fbs_value", fbs_val["value"], "mg/dL", {"ts": fbs_val["ts"]})
        )

    # eHbA1c (estimated HbA1c from average glucose)
    avg_glucose = mean(v["value"] for v in values)
    ehba1c = round((avg_glucose + 46.7) / 28.7, 2)
    extra = {"avg_glucose": round(avg_glucose, 1)}
    metrics.append(make_metric("ehba1c_value", ehba1c, "%", extra))

    # GSS (Glucose Stability Score) - Coefficient of Variation
    # Day: 6 AM - 10 PM IST, Night: 10 PM - 6 AM IST
    def calculate_gss(glucose_values):
        """Calculate GSS as Coefficient of Variation: (std_dev / mean) * 100"""
        if len(glucose_values) < 2:  # Need at least 2 points for std dev
            return None
        avg = mean(glucose_values)
        if avg == 0:  # Avoid division by zero
            return None
        sd = stdev(glucose_values)
        cv = (sd / avg) * 100
        return round(cv, 2)

    # Split glucose readings by day (6 AM - 10 PM) and night (10 PM - 6 AM)
    day_values = []
    night_values = []

    for v in values:
        ts_utc = datetime.fromisoformat(v["ts"])
        ts_ist = ts_utc.astimezone(tz)
        hour = ts_ist.hour

        # Day: 6 AM (6) to 10 PM (22) - inclusive of 6, exclusive of 22
        if 6 <= hour < 22:
            day_values.append(v["value"])
        # Night: 10 PM (22) to 6 AM (6) - inclusive of 22, exclusive of 6
        else:
            night_values.append(v["value"])

    # Calculate GSS for day
    gss_day = calculate_gss(day_values)
    if gss_day is not None:
        metrics.append(make_metric("gss_day", gss_day, "%", {"count": len(day_values)}))

    # Calculate GSS for night
    gss_night = calculate_gss(night_values)
    if gss_night is not None:
        metrics.append(make_metric("gss_night", gss_night, "%", {"count": len(night_values)}))

    # Latest glucose
    latest_val = max(values, key=lambda x: x["ts"])
    metrics.append(
        make_metric("glucose_value", latest_val["value"], "mg/dL", {"ts": latest_val["ts"]})
    )

    return metrics
