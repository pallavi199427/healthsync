"""
IP/IS Metrics Computation Module

Calculates Insulin Production (IP) and Insulin Sensitivity (IS) metrics
based on meal timestamps and CGM data analysis.

Adapted from IS-IP-Calculation-based-on-meal-timestamp project.
"""

import numpy as np
import pandas as pd
from datetime import datetime, timezone, timedelta
from sklearn.linear_model import LinearRegression
from typing import Optional, Dict, List, Tuple
import psycopg
from zoneinfo import ZoneInfo


async def compute_ipis_metrics(repo, user_id: str, day: int, now, tz_name: str = "Asia/Kolkata") -> list[dict]:
    """
    Compute IP and IS metrics for a given user/day.

    Strategy:
    - Fetch all meals for the day
    - Fetch CGM data (24h before first meal through end of day)
    - Calculate IP/IS for each meal
    - Store the LATEST meal's IP/IS values in daily_metrics

    Returns:
    - List of metric dicts for insulin_sensitivity and insulin_production
    """
    tz = ZoneInfo(tz_name)

    # Fetch meals for the day
    meals = await _fetch_meals_for_day(repo, user_id, day, tz)

    if not meals:
        # No meals, no IP/IS to calculate
        return []

    # Sort meals by timestamp (ascending) to find latest
    meals.sort(key=lambda m: m['timestamp'])

    # Get date range for CGM data (24h before first meal through end of day)
    first_meal_ts = meals[0]['timestamp']
    cgm_start = first_meal_ts - timedelta(hours=24)

    # End of day in IST, converted to UTC
    day_str = str(day)
    year = int(day_str[:4])
    month = int(day_str[4:6])
    day_num = int(day_str[6:8])
    day_end_ist = datetime(year, month, day_num, 23, 59, 59, tzinfo=tz)
    day_end = day_end_ist.astimezone(timezone.utc)

    # Fetch CGM data
    cgm_df = await _fetch_cgm_data(repo, user_id, cgm_start, day_end)

    if cgm_df.empty:
        # No CGM data, can't calculate IP/IS
        return []

    # Prepare CGM data (smoothing, rate of change)
    cgm_df = _prepare_cgm_data(cgm_df)

    # Calculate IP/IS for each meal
    meal_results = []
    for meal in meals:
        result = _calculate_ip_is_for_meal(meal, cgm_df)
        if result:
            meal_results.append(result)

    if not meal_results:
        # No valid IP/IS calculations
        return []

    # Get the LATEST meal's IP/IS (last in sorted list)
    latest_result = meal_results[-1]

    # Ensure updatedAt is always ISO string
    if isinstance(now, datetime):
        updated_at = now.isoformat()
    else:
        updated_at = datetime.fromtimestamp(now, tz=timezone.utc).isoformat()

    # Return metrics in standard format
    return [
        {
            "dateYYYYMMDD": day,
            "metric": "insulin_sensitivity",
            "value": float(latest_result['is_normalized']),
            "unit": "%",
            "version": 1,
            "updatedAt": updated_at,
        },
        {
            "dateYYYYMMDD": day,
            "metric": "insulin_production",
            "value": float(latest_result['ip_normalized']),
            "unit": "%",
            "version": 1,
            "updatedAt": updated_at,
        }
    ]


async def _fetch_meals_for_day(repo, user_id: str, day: int, tz: ZoneInfo) -> List[Dict]:
    """
    Fetch all meals for a specific day with nutrient information.

    Returns meals with: timestamp, meal_id, carbs_g, protein_g, fat_g, calories
    """
    # Convert day (YYYYMMDD) to IST date range, then to UTC for query
    year = day // 10000
    month = (day % 10000) // 100
    day_num = day % 100

    day_start_ist = datetime(year, month, day_num, 0, 0, 0, tzinfo=tz)
    day_end_ist = datetime(year, month, day_num, 23, 59, 59, 999999, tzinfo=tz)
    start_utc = day_start_ist.astimezone(timezone.utc)
    end_utc = day_end_ist.astimezone(timezone.utc)

    q = """
    SELECT
        m.meal_id,
        m.ts as timestamp,
        m.tag,
        COALESCE(n.carbs_g, 0) as carbs_g,
        COALESCE(n.protein_g, 0) as protein_g,
        COALESCE(n.fat_g, 0) as fat_g,
        COALESCE(n.calories, 0) as calories
    FROM nutrition_meals m
    LEFT JOIN nutrition_meal_nutrients n ON m.meal_id = n.meal_id AND m.user_id = n.user_id
    WHERE m.user_id = %s
      AND m.ts >= %s AND m.ts <= %s
    ORDER BY m.ts ASC
    """

    async with repo.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        await cur.execute(q, (user_id, start_utc, end_utc))
        rows = await cur.fetchall()

    # Filter meals that have nutrient data (at least some carbs or calories)
    meals = [
        dict(r) for r in rows
        if r['carbs_g'] > 0 or r['calories'] > 0
    ]

    return meals


async def _fetch_cgm_data(repo, user_id: str, start_ts: datetime, end_ts: datetime) -> pd.DataFrame:
    """
    Fetch CGM data from cgm_points table for the specified time range.

    Returns DataFrame with columns: timestamp, cgm_value
    """
    q = """
    SELECT ts as timestamp, mgdl as cgm_value
    FROM cgm_points
    WHERE user_id = %s
      AND ts >= %s
      AND ts <= %s
    ORDER BY ts ASC
    """

    async with repo.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        await cur.execute(q, (user_id, start_ts, end_ts))
        rows = await cur.fetchall()

    if not rows:
        return pd.DataFrame()

    # Convert to DataFrame
    df = pd.DataFrame([dict(r) for r in rows])

    # Ensure timestamp is datetime
    if not df.empty:
        df['timestamp'] = pd.to_datetime(df['timestamp'])
        df['cgm_value'] = pd.to_numeric(df['cgm_value'], errors='coerce')

    return df


def _prepare_cgm_data(df: pd.DataFrame) -> pd.DataFrame:
    """
    Prepare CGM data for analysis:
    - Resample to 5-minute intervals
    - Apply Savitzky-Golay smoothing
    - Calculate rate of change
    """
    if df.empty:
        return df

    # Set timestamp as index for resampling
    df = df.set_index('timestamp')

    # Resample to 5-minute intervals, forward fill then interpolate
    df = df.resample('5min').mean()
    df['cgm_value'] = df['cgm_value'].ffill().bfill()

    # Apply simple smoothing (Savitzky-Golay requires scipy, use rolling mean for simplicity)
    window_size = 3  # 15 minutes (3 * 5min intervals)
    df['cgm_smoothed'] = df['cgm_value'].rolling(window=window_size, min_periods=1, center=True).mean()

    # Calculate rate of change (mg/dL per minute)
    df['cgm_roc_raw'] = df['cgm_value'].diff() / 5.0  # 5-minute intervals
    df['cgm_roc_smooth'] = df['cgm_smoothed'].diff() / 5.0

    # Reset index to have timestamp as column
    df = df.reset_index()

    return df


def _calculate_ip_is_for_meal(meal: Dict, cgm_df: pd.DataFrame) -> Optional[Dict]:
    """
    Calculate IP and IS for a single meal.

    Reuses core logic from IP_IS metrics.py:
    - 24h percentile baseline
    - Peak detection within 2h post-meal
    - Slope calculations
    - IS = |decline_slope| / peak_height
    - IP = 0.6*slope_diff + 0.3*early_phase_ratio + 0.1*magnitude_factor
    """
    meal_time = meal['timestamp']

    # Ensure meal_time is timezone-aware
    if meal_time.tzinfo is None:
        meal_time = meal_time.replace(tzinfo=timezone.utc)

    # Find closest CGM point to meal time (within ±45 minutes)
    time_diff = (cgm_df['timestamp'] - meal_time).abs()
    closest_idx = time_diff.idxmin()

    if time_diff.loc[closest_idx] > timedelta(minutes=45):
        # No CGM data close to meal time
        return None

    # Calculate baseline (24h 40th percentile)
    baseline = _calculate_baseline_24h_percentile(cgm_df, meal_time)

    if pd.isna(baseline):
        # Can't determine baseline
        return None

    # Find peak within 2 hours post-meal
    peak_window_start = meal_time
    peak_window_end = meal_time + timedelta(minutes=120)

    peak_window = cgm_df[
        (cgm_df['timestamp'] >= peak_window_start) &
        (cgm_df['timestamp'] <= peak_window_end)
    ]

    if peak_window.empty:
        # No data in peak window
        return None

    peak_idx = peak_window['cgm_value'].idxmax()
    peak_value = cgm_df.loc[peak_idx, 'cgm_value']
    peak_time = cgm_df.loc[peak_idx, 'timestamp']
    peak_height = peak_value - baseline

    if peak_height <= 0:
        # No meaningful glucose rise
        return None

    time_to_peak = (peak_time - meal_time).total_seconds() / 60.0  # minutes

    # Find inflection point (max rate of change between meal and peak)
    inflection_window = cgm_df[
        (cgm_df['timestamp'] >= meal_time) &
        (cgm_df['timestamp'] <= peak_time)
    ]

    if not inflection_window.empty and 'cgm_roc_raw' in inflection_window.columns:
        inflection_idx = inflection_window['cgm_roc_raw'].idxmax()
        inflection_time = cgm_df.loc[inflection_idx, 'timestamp']
    else:
        inflection_idx = closest_idx
        inflection_time = meal_time

    # Calculate slopes using smoothed data
    init_slope_window = cgm_df[
        (cgm_df['timestamp'] >= meal_time) &
        (cgm_df['timestamp'] <= inflection_time)
    ]
    init_slope = _calculate_slope(init_slope_window, meal_time)

    # Post-slope: inflection to 30min after inflection
    post_slope_end = inflection_time + timedelta(minutes=30)
    post_slope_window = cgm_df[
        (cgm_df['timestamp'] >= inflection_time) &
        (cgm_df['timestamp'] <= post_slope_end)
    ]
    post_slope = _calculate_slope(post_slope_window, inflection_time)

    # Decline slope: 30-90 min after peak
    decline_start = peak_time + timedelta(minutes=30)
    decline_end = peak_time + timedelta(minutes=90)
    decline_window = cgm_df[
        (cgm_df['timestamp'] >= decline_start) &
        (cgm_df['timestamp'] <= decline_end)
    ]
    decline_slope = _calculate_slope(decline_window, decline_start)

    # Calculate IS (Insulin Sensitivity)
    is_index = abs(decline_slope) / peak_height if peak_height > 0 else 0
    is_normalized = min(100, max(0, (is_index / 0.015) * 100)) if is_index > 0 else 0

    # Calculate AUCs for IP calculation
    # Early AUC: meal to inflection
    early_auc = _calculate_auc(
        cgm_df,
        meal_time,
        inflection_time,
        baseline
    )

    # Total AUC: meal to 2h post-meal
    total_auc_2hr = _calculate_auc(
        cgm_df,
        meal_time,
        meal_time + timedelta(minutes=120),
        baseline
    )

    # IP components
    slope_diff = abs(post_slope - init_slope)
    early_phase_ratio = early_auc / total_auc_2hr if total_auc_2hr > 0 else 0
    magnitude_factor = np.log1p(max(peak_height, 0)) / 5.0

    # Calculate IP (Insulin Production)
    ip_index = (0.6 * slope_diff) + (0.3 * early_phase_ratio) + (0.1 * magnitude_factor)

    if pd.isna(ip_index) or np.isinf(ip_index):
        ip_index = 0.0

    ip_normalized = min(100, max(0, (ip_index / 0.5) * 100)) if ip_index > 0 else 0

    return {
        'meal_id': meal['meal_id'],
        'timestamp': meal_time,
        'baseline': baseline,
        'peak_value': peak_value,
        'peak_height': peak_height,
        'time_to_peak': time_to_peak,
        'is_index': is_index,
        'is_normalized': is_normalized,
        'ip_index': ip_index,
        'ip_normalized': ip_normalized,
        'initial_slope': init_slope,
        'post_slope': post_slope,
        'decline_slope': decline_slope,
    }


def _calculate_baseline_24h_percentile(cgm_df: pd.DataFrame, meal_time: datetime, percentile: int = 40) -> float:
    """
    Calculate baseline as 40th percentile of 24h CGM data before meal.
    More robust than simple mean.

    Reused from IP_IS metrics.py
    """
    window_start = meal_time - timedelta(hours=24)

    baseline_window = cgm_df[
        (cgm_df['timestamp'] >= window_start) &
        (cgm_df['timestamp'] < meal_time)
    ]

    if len(baseline_window) >= 20:  # Minimum 20 points for robust baseline
        return np.percentile(baseline_window['cgm_value'].dropna(), percentile)

    # Fallback: 30-minute pre-meal mean
    window_start_30min = meal_time - timedelta(minutes=30)
    baseline_window_30min = cgm_df[
        (cgm_df['timestamp'] >= window_start_30min) &
        (cgm_df['timestamp'] < meal_time)
    ]

    if len(baseline_window_30min) > 0:
        return baseline_window_30min['cgm_value'].mean()

    # Final fallback: closest point before meal
    pre_meal = cgm_df[cgm_df['timestamp'] < meal_time]
    if not pre_meal.empty:
        return pre_meal.iloc[-1]['cgm_value']

    return np.nan


def _calculate_slope(window: pd.DataFrame, reference_time: datetime) -> float:
    """
    Calculate slope using linear regression on smoothed CGM data.

    Reused from IP_IS metrics.py
    """
    if window.empty or len(window) < 2:
        return 0.0

    # Use smoothed data for slope calculation
    if 'cgm_smoothed' not in window.columns:
        return 0.0

    # Time in minutes from reference
    time_minutes = (window['timestamp'] - reference_time).dt.total_seconds() / 60.0
    glucose_values = window['cgm_smoothed']

    # Remove NaN values
    valid_mask = ~glucose_values.isna() & ~time_minutes.isna()

    if valid_mask.sum() < 2:
        return 0.0

    X = time_minutes[valid_mask].values.reshape(-1, 1)
    y = glucose_values[valid_mask].values

    try:
        model = LinearRegression()
        model.fit(X, y)
        return float(model.coef_[0])
    except Exception:
        return 0.0


def _calculate_auc(cgm_df: pd.DataFrame, start_time: datetime, end_time: datetime, baseline: float) -> float:
    """
    Calculate Area Under Curve (AUC) for glucose excursion above baseline.

    Uses trapezoidal integration.
    Reused from IP_IS metrics.py
    """
    window = cgm_df[
        (cgm_df['timestamp'] >= start_time) &
        (cgm_df['timestamp'] <= end_time)
    ]

    if len(window) < 2 or 'cgm_smoothed' not in window.columns:
        return 0.0

    # Time in minutes from start
    time_minutes = (window['timestamp'] - start_time).dt.total_seconds() / 60.0

    # Glucose excursion above baseline (non-negative)
    glucose_excursion = np.maximum(window['cgm_smoothed'] - baseline, 0)

    try:
        auc = np.trapezoid(glucose_excursion, time_minutes)
        return float(auc)
    except Exception:
        return 0.0
