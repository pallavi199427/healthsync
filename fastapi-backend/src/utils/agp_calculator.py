"""
AGP (Ambulatory Glucose Profile) Calculator

This module provides utilities for calculating AGP percentiles from glucose readings.
AGP shows the typical daily glucose pattern by computing percentiles across multiple days.
"""

from typing import List, Dict, Any
from datetime import datetime
import numpy as np


def calculate_agp(
    readings: List[Dict[str, Any]],
    interval_minutes: int = 60
) -> Dict[str, Any]:
    """
    Calculate AGP percentiles from glucose readings.

    This function groups glucose readings by time-of-day into buckets (default 60-minute intervals)
    and calculates percentiles (10th, 25th, median, 75th, 90th) for each bucket across all days.

    Args:
        readings: List of glucose reading dictionaries with 'timestamp' and 'value' keys
        interval_minutes: Size of time buckets in minutes (default: 60 = hourly buckets)

    Returns:
        Dictionary containing:
        - timePoints: List of time points in hours (e.g., [0, 1, 2, ..., 23])
        - percentiles: Dictionary with p10, p25, median, p75, p90 arrays
        - stats: Dictionary with totalReadings and daysOfData

    Example:
        >>> readings = [
        ...     {"timestamp": "2025-12-01T08:30:00+00:00", "value": 120},
        ...     {"timestamp": "2025-12-02T08:30:00+00:00", "value": 115},
        ... ]
        >>> result = calculate_agp(readings, 60)
        >>> result['percentiles']['median']  # Median glucose for each hour (in IST)
    """
    if not readings:
        return {
            "timePoints": [],
            "percentiles": {
                "p10": [],
                "p25": [],
                "median": [],
                "p75": [],
                "p90": []
            },
            "stats": {
                "totalReadings": 0,
                "daysOfData": 0
            }
        }

    # Calculate number of buckets for 24 hours
    points_per_day = (24 * 60) // interval_minutes

    # Initialize buckets for each time interval
    buckets: List[List[float]] = [[] for _ in range(points_per_day)]

    # Track date range for statistics
    timestamps = []

    # Group readings into time buckets based on time-of-day (in IST)
    from zoneinfo import ZoneInfo
    ist = ZoneInfo('Asia/Kolkata')

    for reading in readings:
        try:
            # Parse timestamp (handle both ISO format with Z and without)
            ts_str = reading.get('timestamp', '')
            if not ts_str:
                continue

            # Parse the timestamp and convert to IST
            if ts_str.endswith('Z'):
                dt = datetime.fromisoformat(ts_str.replace('Z', '+00:00'))
            else:
                dt = datetime.fromisoformat(ts_str)

            # Convert to IST for time-of-day bucketing
            dt_ist = dt.astimezone(ist)

            timestamps.append(dt)

            # Calculate minute of day in IST (0-1439)
            minute_of_day = dt_ist.hour * 60 + dt_ist.minute

            # Determine which bucket this reading belongs to
            bucket_index = minute_of_day // interval_minutes

            # Get glucose value
            value = reading.get('value')
            if value is not None and 0 <= bucket_index < points_per_day:
                buckets[bucket_index].append(float(value))

        except (ValueError, AttributeError, KeyError) as e:
            # Skip invalid readings
            continue

    # Calculate time points in hours
    time_points = [(i * interval_minutes) / 60 for i in range(points_per_day)]

    # Calculate percentiles for each bucket
    p10_values = []
    p25_values = []
    median_values = []
    p75_values = []
    p90_values = []

    for bucket_idx, bucket in enumerate(buckets):
        if len(bucket) > 0:
            # Sort values for percentile calculation
            sorted_bucket = np.array(bucket)

            # Calculate percentiles using numpy
            p10_values.append(float(np.percentile(sorted_bucket, 10)))
            p25_values.append(float(np.percentile(sorted_bucket, 25)))
            median_values.append(float(np.percentile(sorted_bucket, 50)))
            p75_values.append(float(np.percentile(sorted_bucket, 75)))
            p90_values.append(float(np.percentile(sorted_bucket, 90)))
        else:
            # No data for this time bucket - fill with previous value or default
            if len(median_values) > 0:
                # Use previous bucket's values
                prev_median = median_values[-1]
                p10_values.append(prev_median - 40)
                p25_values.append(prev_median - 20)
                median_values.append(prev_median)
                p75_values.append(prev_median + 20)
                p90_values.append(prev_median + 40)
            else:
                # Use default values (120 mg/dL as baseline)
                default_median = 120
                p10_values.append(default_median - 40)
                p25_values.append(default_median - 20)
                median_values.append(default_median)
                p75_values.append(default_median + 20)
                p90_values.append(default_median + 40)

    # Calculate statistics
    total_readings = len(readings)
    days_of_data = 0
    if timestamps:
        date_range = max(timestamps) - min(timestamps)
        days_of_data = round(date_range.total_seconds() / (24 * 3600), 1)

    return {
        "timePoints": time_points,
        "percentiles": {
            "p10": p10_values,
            "p25": p25_values,
            "median": median_values,
            "p75": p75_values,
            "p90": p90_values
        },
        "stats": {
            "totalReadings": total_readings,
            "daysOfData": days_of_data
        }
    }
