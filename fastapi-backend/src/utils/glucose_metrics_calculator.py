"""
Glucose Metrics Calculator

Calculates glucose metrics (TIR, dips, CV, NAUC, meal spikes) from glucose readings.
All calculations use IST (Asia/Kolkata) timezone for day/night classification and daily grouping.
"""

from typing import List, Dict, Any
from datetime import datetime, timedelta
from collections import defaultdict
from zoneinfo import ZoneInfo
import numpy as np


# Glucose thresholds (mg/dL) — single source of truth for backend.
# Frontend mirror: frontend/src/utils/glucoseCalculations.ts GLUCOSE_THRESHOLDS
# Keep both in sync when clinical values change.
GLUCOSE_THRESHOLDS = {
    "VERY_LOW": 54,
    "LOW": 70,
    "TARGET_LOW": 70,
    "TARGET_HIGH": 180,
    "HIGH": 180,
    "VERY_HIGH": 250
}

# Time ranges in IST
TIME_RANGES = {
    "NIGHT_START": 22,  # 10 PM IST
    "NIGHT_END": 6,      # 6 AM IST
}

# Meal spike threshold
MEAL_SPIKE_THRESHOLD = 70  # mg/dL


def calculate_time_in_range(readings: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Calculate Time in Range metrics.

    Returns overall and daily TBR/TIR/TAR percentages and episode counts.
    All dates are in IST timezone.
    """
    if not readings:
        return {
            "overall": {
                "tbr": 0, "tir": 0, "tar": 0,
                "tbrHours": 0, "tirHours": 0, "tarHours": 0,
                "tbrEpisodes": 0, "tarEpisodes": 0
            },
            "daily": []
        }

    ist = ZoneInfo('Asia/Kolkata')

    # Group readings by IST date
    daily_readings = defaultdict(list)
    for reading in readings:
        dt_utc = datetime.fromisoformat(reading['timestamp'].replace('Z', '+00:00'))
        dt_ist = dt_utc.astimezone(ist)
        date_key = dt_ist.date().isoformat()
        daily_readings[date_key].append(reading)

    # Calculate overall metrics
    tbr_count = sum(1 for r in readings if r['value'] < GLUCOSE_THRESHOLDS['TARGET_LOW'])
    tir_count = sum(1 for r in readings if GLUCOSE_THRESHOLDS['TARGET_LOW'] <= r['value'] <= GLUCOSE_THRESHOLDS['TARGET_HIGH'])
    tar_count = sum(1 for r in readings if r['value'] > GLUCOSE_THRESHOLDS['TARGET_HIGH'])

    total = len(readings)
    tbr_pct = (tbr_count / total) * 100 if total > 0 else 0
    tir_pct = (tir_count / total) * 100 if total > 0 else 0
    tar_pct = (tar_count / total) * 100 if total > 0 else 0

    # Assuming 5-minute intervals
    interval_hours = 5 / 60
    tbr_hours = tbr_count * interval_hours
    tir_hours = tir_count * interval_hours
    tar_hours = tar_count * interval_hours

    # Count episodes
    tbr_episodes = 0
    tar_episodes = 0
    in_tbr = False
    in_tar = False

    sorted_readings = sorted(readings, key=lambda r: r['timestamp'])
    for reading in sorted_readings:
        if reading['value'] < GLUCOSE_THRESHOLDS['TARGET_LOW']:
            if not in_tbr:
                tbr_episodes += 1
                in_tbr = True
            in_tar = False
        elif reading['value'] > GLUCOSE_THRESHOLDS['TARGET_HIGH']:
            if not in_tar:
                tar_episodes += 1
                in_tar = True
            in_tbr = False
        else:
            in_tbr = False
            in_tar = False

    # Calculate daily metrics
    daily_metrics = []
    for date_key in sorted(daily_readings.keys()):
        day_readings = daily_readings[date_key]
        day_total = len(day_readings)

        day_tbr = sum(1 for r in day_readings if r['value'] < GLUCOSE_THRESHOLDS['TARGET_LOW'])
        day_tir = sum(1 for r in day_readings if GLUCOSE_THRESHOLDS['TARGET_LOW'] <= r['value'] <= GLUCOSE_THRESHOLDS['TARGET_HIGH'])
        day_tar = sum(1 for r in day_readings if r['value'] > GLUCOSE_THRESHOLDS['TARGET_HIGH'])

        daily_metrics.append({
            "date": date_key,
            "tbr": round((day_tbr / day_total) * 100, 1) if day_total > 0 else 0,
            "tir": round((day_tir / day_total) * 100, 1) if day_total > 0 else 0,
            "tar": round((day_tar / day_total) * 100, 1) if day_total > 0 else 0,
            "tbrHours": round(day_tbr * interval_hours, 1),
            "tirHours": round(day_tir * interval_hours, 1),
            "tarHours": round(day_tar * interval_hours, 1)
        })

    return {
        "overall": {
            "tbr": round(tbr_pct, 1),
            "tir": round(tir_pct, 1),
            "tar": round(tar_pct, 1),
            "tbrHours": round(tbr_hours, 1),
            "tirHours": round(tir_hours, 1),
            "tarHours": round(tar_hours, 1),
            "tbrEpisodes": tbr_episodes,
            "tarEpisodes": tar_episodes
        },
        "daily": daily_metrics
    }


def detect_glucose_dips(readings: List[Dict[str, Any]], threshold: float = 70) -> Dict[str, Any]:
    """
    Detect glucose dip episodes (< threshold for >= 15 minutes).

    Classifies dips as day/night based on IST hour.
    Returns overall summary, daily counts, and dip details.
    """
    if not readings:
        return {
            "overall": {"totalDips": 0, "dayDips": 0, "nightDips": 0, "avgDuration": 0},
            "daily": [],
            "details": []
        }

    ist = ZoneInfo('Asia/Kolkata')
    sorted_readings = sorted(readings, key=lambda r: r['timestamp'])

    dips = []
    dip_start = None
    dip_readings = []

    for i, reading in enumerate(sorted_readings):
        dt_utc = datetime.fromisoformat(reading['timestamp'].replace('Z', '+00:00'))
        dt_ist = dt_utc.astimezone(ist)

        if reading['value'] < threshold:
            if dip_start is None:
                dip_start = reading
            dip_readings.append(reading)
        else:
            # End of dip
            if dip_start is not None and len(dip_readings) >= 3:  # >= 15 min (3 readings at 5-min intervals)
                start_dt = datetime.fromisoformat(dip_start['timestamp'].replace('Z', '+00:00')).astimezone(ist)
                end_dt = datetime.fromisoformat(dip_readings[-1]['timestamp'].replace('Z', '+00:00')).astimezone(ist)

                # Find nadir
                nadir_reading = min(dip_readings, key=lambda r: r['value'])
                nadir_dt = datetime.fromisoformat(nadir_reading['timestamp'].replace('Z', '+00:00')).astimezone(ist)

                duration_min = len(dip_readings) * 5
                is_night = start_dt.hour >= TIME_RANGES['NIGHT_START'] or start_dt.hour < TIME_RANGES['NIGHT_END']

                dips.append({
                    "startTime": start_dt.isoformat(),
                    "endTime": end_dt.isoformat(),
                    "duration": duration_min,
                    "nadir": round(nadir_reading['value'], 1),
                    "nadirTime": nadir_dt.isoformat(),
                    "isDayTime": not is_night
                })

            dip_start = None
            dip_readings = []

    # Handle dip at end of data
    if dip_start is not None and len(dip_readings) >= 3:
        start_dt = datetime.fromisoformat(dip_start['timestamp'].replace('Z', '+00:00')).astimezone(ist)
        end_dt = datetime.fromisoformat(dip_readings[-1]['timestamp'].replace('Z', '+00:00')).astimezone(ist)
        nadir_reading = min(dip_readings, key=lambda r: r['value'])
        nadir_dt = datetime.fromisoformat(nadir_reading['timestamp'].replace('Z', '+00:00')).astimezone(ist)
        duration_min = len(dip_readings) * 5
        is_night = start_dt.hour >= TIME_RANGES['NIGHT_START'] or start_dt.hour < TIME_RANGES['NIGHT_END']

        dips.append({
            "startTime": start_dt.isoformat(),
            "endTime": end_dt.isoformat(),
            "duration": duration_min,
            "nadir": round(nadir_reading['value'], 1),
            "nadirTime": nadir_dt.isoformat(),
            "isDayTime": not is_night
        })

    # Calculate daily counts
    daily_dips = defaultdict(lambda: {"dayDips": 0, "nightDips": 0})
    for dip in dips:
        dip_date = datetime.fromisoformat(dip['startTime']).date().isoformat()
        if dip['isDayTime']:
            daily_dips[dip_date]['dayDips'] += 1
        else:
            daily_dips[dip_date]['nightDips'] += 1

    daily_metrics = [
        {
            "date": date,
            "dayDips": counts['dayDips'],
            "nightDips": counts['nightDips'],
            "totalDips": counts['dayDips'] + counts['nightDips']
        }
        for date, counts in sorted(daily_dips.items())
    ]

    # Overall summary
    day_dips = sum(1 for d in dips if d['isDayTime'])
    night_dips = len(dips) - day_dips
    avg_duration = sum(d['duration'] for d in dips) / len(dips) if dips else 0

    return {
        "overall": {
            "totalDips": len(dips),
            "dayDips": day_dips,
            "nightDips": night_dips,
            "avgDuration": round(avg_duration, 1)
        },
        "daily": daily_metrics,
        "details": dips
    }


def calculate_average_and_cv(readings: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Calculate average glucose, standard deviation, and coefficient of variation.

    Returns overall and daily metrics grouped by IST date.
    """
    if not readings:
        return {
            "overall": {"mean": 0, "stdDev": 0, "cv": 0, "min": 0, "max": 0},
            "daily": []
        }

    ist = ZoneInfo('Asia/Kolkata')

    # Group by IST date
    daily_readings = defaultdict(list)
    for reading in readings:
        dt_utc = datetime.fromisoformat(reading['timestamp'].replace('Z', '+00:00'))
        dt_ist = dt_utc.astimezone(ist)
        date_key = dt_ist.date().isoformat()
        daily_readings[date_key].append(reading['value'])

    # Overall metrics
    values = [r['value'] for r in readings]
    mean = np.mean(values)
    std_dev = np.std(values)
    cv = (std_dev / mean) * 100 if mean > 0 else 0

    # Daily metrics
    daily_metrics = []
    for date_key in sorted(daily_readings.keys()):
        day_values = daily_readings[date_key]
        day_mean = np.mean(day_values)
        day_std = np.std(day_values)
        day_cv = (day_std / day_mean) * 100 if day_mean > 0 else 0

        daily_metrics.append({
            "date": date_key,
            "mean": round(day_mean, 1),
            "stdDev": round(day_std, 1),
            "cv": round(day_cv, 1),
            "min": round(min(day_values), 1),
            "max": round(max(day_values), 1)
        })

    return {
        "overall": {
            "mean": round(mean, 1),
            "stdDev": round(std_dev, 1),
            "cv": round(cv, 1),
            "min": round(min(values), 1),
            "max": round(max(values), 1)
        },
        "daily": daily_metrics
    }


def calculate_nauc(readings: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Calculate Nocturnal AUC (Area Under Curve) during night hours (22:00-06:00 IST).

    Uses trapezoidal integration. Returns overall and daily NAUC.
    """
    if not readings:
        return {"overall": 0, "daily": []}

    ist = ZoneInfo('Asia/Kolkata')

    # Filter night readings (22:00-06:00 IST)
    night_readings = []
    for reading in readings:
        dt_utc = datetime.fromisoformat(reading['timestamp'].replace('Z', '+00:00'))
        dt_ist = dt_utc.astimezone(ist)
        if dt_ist.hour >= TIME_RANGES['NIGHT_START'] or dt_ist.hour < TIME_RANGES['NIGHT_END']:
            night_readings.append({
                **reading,
                'ist_datetime': dt_ist,
                'ist_date': dt_ist.date().isoformat()
            })

    if not night_readings:
        return {"overall": 0, "daily": []}

    # Sort by timestamp
    night_readings.sort(key=lambda r: r['ist_datetime'])

    # Calculate overall NAUC
    total_auc = 0
    for i in range(1, len(night_readings)):
        t1 = night_readings[i-1]['ist_datetime']
        t2 = night_readings[i]['ist_datetime']
        dt_hours = (t2 - t1).total_seconds() / 3600

        y1 = night_readings[i-1]['value']
        y2 = night_readings[i]['value']

        total_auc += (y1 + y2) / 2 * dt_hours

    # Calculate daily NAUC
    daily_readings = defaultdict(list)
    for reading in night_readings:
        daily_readings[reading['ist_date']].append(reading)

    daily_metrics = []
    for date_key in sorted(daily_readings.keys()):
        day_nights = daily_readings[date_key]
        day_nights.sort(key=lambda r: r['ist_datetime'])

        day_auc = 0
        for i in range(1, len(day_nights)):
            t1 = day_nights[i-1]['ist_datetime']
            t2 = day_nights[i]['ist_datetime']
            dt_hours = (t2 - t1).total_seconds() / 3600

            y1 = day_nights[i-1]['value']
            y2 = day_nights[i]['value']

            day_auc += (y1 + y2) / 2 * dt_hours

        avg_night_glucose = np.mean([r['value'] for r in day_nights])

        daily_metrics.append({
            "date": date_key,
            "nauc": round(day_auc, 1),
            "avgNightGlucose": round(avg_night_glucose, 1)
        })

    return {
        "overall": round(total_auc, 1),
        "daily": daily_metrics
    }


def detect_meal_spikes(readings: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Auto-detect meal spikes from glucose patterns.

    A spike is a glucose rise >= 70 mg/dL within 2 hours.
    All times in IST.
    """
    if len(readings) < 2:
        return {
            "overall": {"totalSpikes": 0, "avgSpike": 0, "maxSpike": 0},
            "daily": [],
            "details": []
        }

    ist = ZoneInfo('Asia/Kolkata')
    sorted_readings = sorted(readings, key=lambda r: r['timestamp'])

    spikes = []
    detected_times = set()

    for i in range(len(sorted_readings) - 1):
        current = sorted_readings[i]
        current_dt = datetime.fromisoformat(current['timestamp'].replace('Z', '+00:00')).astimezone(ist)
        current_time_key = current_dt.isoformat()[:16]  # Round to minute

        # Skip if we already detected a spike near this time
        if current_time_key in detected_times:
            continue

        # Look ahead 2 hours for peak
        two_hours_later = current_dt + timedelta(hours=2)
        future_readings = [
            r for r in sorted_readings[i+1:]
            if datetime.fromisoformat(r['timestamp'].replace('Z', '+00:00')).astimezone(ist) <= two_hours_later
        ]

        if not future_readings:
            continue

        # Find peak
        peak_reading = max(future_readings, key=lambda r: r['value'])
        spike_magnitude = peak_reading['value'] - current['value']

        # Only count spikes >= 70 mg/dL
        if spike_magnitude >= MEAL_SPIKE_THRESHOLD:
            peak_dt = datetime.fromisoformat(peak_reading['timestamp'].replace('Z', '+00:00')).astimezone(ist)

            spikes.append({
                "timestamp": current_dt.isoformat(),
                "preGlucose": round(current['value'], 1),
                "peakGlucose": round(peak_reading['value'], 1),
                "peakTime": peak_dt.isoformat(),
                "spike": round(spike_magnitude, 1)
            })

            # Mark this time as detected (prevent duplicates within 3 hours)
            for j in range(-18, 19):  # ±3 hours at 10-min resolution
                time_key = (current_dt + timedelta(minutes=j*10)).isoformat()[:16]
                detected_times.add(time_key)

    # Calculate daily counts
    daily_spikes = defaultdict(list)
    for spike in spikes:
        spike_date = datetime.fromisoformat(spike['timestamp']).date().isoformat()
        daily_spikes[spike_date].append(spike['spike'])

    daily_metrics = [
        {
            "date": date,
            "count": len(spikes_list),
            "avgSpike": round(np.mean(spikes_list), 1) if spikes_list else 0
        }
        for date, spikes_list in sorted(daily_spikes.items())
    ]

    # Overall summary
    spike_values = [s['spike'] for s in spikes]

    return {
        "overall": {
            "totalSpikes": len(spikes),
            "avgSpike": round(np.mean(spike_values), 1) if spike_values else 0,
            "maxSpike": round(max(spike_values), 1) if spike_values else 0
        },
        "daily": daily_metrics,
        "details": spikes
    }
