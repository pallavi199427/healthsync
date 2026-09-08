from __future__ import annotations

import bisect
from datetime import datetime, timedelta, timezone
from typing import Any


def _yyyymmdd_range(start_dt: datetime, end_dt: datetime) -> list[int]:
    days: list[int] = []
    cur = start_dt.date()
    end = end_dt.date()
    while cur <= end and len(days) <= 60:
        days.append(cur.year * 10000 + cur.month * 100 + cur.day)
        cur += timedelta(days=1)
    return days


def _spike_score(avg_spike: float) -> str:
    if avg_spike <= 20:
        return "Excellent"
    if avg_spike <= 40:
        return "Good"
    if avg_spike <= 60:
        return "Fair"
    return "Poor"


def compute_food_iq(meals: list[dict], readings: list[dict]) -> list[dict[str, Any]]:
    """
    Correlate food items from logged meals with post-meal glucose spikes.

    Args:
        meals:    List of meal dicts, each with 'ts' (datetime) and
                  'food_items' (list of dicts with 'name').
        readings: List of glucose reading dicts with 'timestamp' (ISO-8601)
                  and 'value' (float).

    Returns:
        List of food-IQ items sorted by avgSpike descending.
    """
    if not readings:
        return []

    reading_timestamps = [
        datetime.fromisoformat(r["timestamp"].replace("Z", "+00:00")).timestamp()
        for r in readings
    ]

    food_stats: dict[str, dict] = {}

    for meal in meals:
        if not meal.get("food_items") or not meal.get("ts"):
            continue

        meal_ts = meal["ts"].timestamp()

        start_idx = bisect.bisect_left(reading_timestamps, meal_ts - 15 * 60)
        end_idx = bisect.bisect_right(reading_timestamps, meal_ts + 120 * 60)
        window = readings[start_idx:end_idx]
        if not window:
            continue

        baseline_reading = next(
            (r for r in window
             if datetime.fromisoformat(r["timestamp"].replace("Z", "+00:00")).timestamp() >= meal_ts),
            window[0],
        )
        baseline_val = baseline_reading["value"]
        peak_val = max(window, key=lambda r: r["value"])["value"]
        spike = max(0.0, peak_val - baseline_val)

        for item in meal.get("food_items", []):
            if isinstance(item, str):
                continue
            name = item.get("name")
            if not name:
                continue
            stats = food_stats.setdefault(name, {"occurrences": 0, "total_spike": 0.0, "total_peak": 0.0})
            stats["occurrences"] += 1
            stats["total_spike"] += spike
            stats["total_peak"] += peak_val

    results = []
    for name, stats in food_stats.items():
        n = stats["occurrences"]
        avg_spike = stats["total_spike"] / n
        avg_peak = stats["total_peak"] / n
        results.append({
            "foodName": name,
            "occurrences": n,
            "avgSpike": round(avg_spike, 1),
            "avgPeakValue": round(avg_peak, 1),
            "safetyScore": _spike_score(avg_spike),
        })

    results.sort(key=lambda x: x["avgSpike"], reverse=True)
    return results
