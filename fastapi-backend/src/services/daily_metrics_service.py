from __future__ import annotations

from typing import Optional

from ..constants import METRIC_UNITS, METRIC_LABELS
from ..repositories import HealthRepository, NutritionRepository


async def fetch_daily_metrics(
    health_repo: HealthRepository,
    nutrition_repo: NutritionRepository,
    user_id: str,
    days: Optional[list[int]],
    since: Optional[int],
    latest_only: bool,
) -> list[dict]:
    rows = await health_repo.get_metrics_for_days(
        user_id=user_id,
        days=days,
        since_unix=since,
    )

    if latest_only:
        latest: dict = {}
        for r in rows:
            key = (r["dateYYYYMMDD"], r["metric"])
            if key not in latest or r["updatedAt"] > latest[key]["updatedAt"]:
                latest[key] = r
        rows = list(latest.values())

    grouped: dict = {}
    for r in rows:
        day = r["dateYYYYMMDD"]
        if day not in grouped:
            grouped[day] = {
                "date": f"{day//10000:04d}-{(day%10000)//100:02d}-{day%100:02d}",
                "date_yyyymmdd": day,
                "metrics": {},
                "meals": [],
            }

        if r["metric"] == "energy":
            grouped[day]["metrics"]["energy"] = {
                "todayMetrics": r.get("todayMetrics"),
                "macros": r.get("macros"),
                "dailyFlow": r.get("dailyFlow"),
            }
        else:
            grouped[day]["metrics"][r["metric"]] = {
                "value": r["value"],
                "unit": METRIC_UNITS.get(r["metric"]),
                "label": METRIC_LABELS.get(r["metric"], r["metric"]),
            }

    meals_by_day = await nutrition_repo.get_meals_for_days(user_id, list(grouped.keys()))
    for day, meals in meals_by_day.items():
        if day in grouped:
            grouped[day]["meals"] = meals

    return list(grouped.values())
