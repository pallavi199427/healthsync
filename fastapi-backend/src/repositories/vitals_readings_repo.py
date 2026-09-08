from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from .base import BaseRepository

logger = logging.getLogger(__name__)

_MAX_READINGS = 10000


def _effective_limit(limit: Optional[int]) -> int:
    return min(limit, _MAX_READINGS) if limit else _MAX_READINGS


def _resolve_date_range(start_date, end_date, timezone_str):
    from datetime import timezone as dt_timezone
    from zoneinfo import ZoneInfo

    user_tz = ZoneInfo(timezone_str) if timezone_str else dt_timezone.utc

    if not end_date:
        end_dt = datetime.now(user_tz)
        end_date = end_dt.strftime('%Y-%m-%d')
    else:
        end_dt = datetime.strptime(end_date, '%Y-%m-%d').replace(tzinfo=user_tz)
        end_date = end_dt.strftime('%Y-%m-%d')

    if not start_date:
        start_dt = end_dt - timedelta(days=7)
        start_date = start_dt.strftime('%Y-%m-%d')
    else:
        start_dt = datetime.strptime(start_date, '%Y-%m-%d').replace(tzinfo=user_tz)
        start_date = start_dt.strftime('%Y-%m-%d')

    start_utc = start_dt.astimezone(dt_timezone.utc)
    end_utc = end_dt.astimezone(dt_timezone.utc) + timedelta(days=1)

    return start_date, end_date, start_utc, end_utc


def _base_response(user_id, sd, ed, readings):
    return {"user_id": user_id, "start_date": sd, "end_date": ed, "count": len(readings), "readings": readings}


def _fmt_ts(row, key):
    v = row.get(key)
    return v.isoformat() if v else None


class VitalsReadingsRepository(BaseRepository):

    async def get_glucose_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT ts, mgdl, sensor_serial, source, device_id FROM cgm_points "
                "WHERE user_id=%s AND ts>=%s AND ts<%s ORDER BY ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["ts"].isoformat(),
                "value": float(row["mgdl"]),
                "unit": "mg/dL",
                "sensor_serial": row["sensor_serial"],
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_heart_rate_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, bpm, source, device_id FROM heart_rate_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": float(row["bpm"]),
                "unit": "BPM",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_hrv_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, sdnn_ms, source, device_id FROM hrv_sdnn_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": float(row["sdnn_ms"]),
                "unit": "ms",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_spo2_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, percent, source, device_id FROM spo2_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": float(row["percent"]),
                "unit": "%",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_respiratory_rate_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, breaths_per_min, source, device_id FROM resp_rate_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": float(row["breaths_per_min"]),
                "unit": "breaths/min",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_blood_pressure_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, sbp_mmHg, dbp_mmHg, source, device_id FROM bp_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "systolic": float(row["sbp_mmhg"]) if row["sbp_mmhg"] is not None else None,
                "diastolic": float(row["dbp_mmhg"]) if row["dbp_mmhg"] is not None else None,
                "unit": "mmHg",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_steps_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, steps, source, device_id FROM steps_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        total_steps = sum(int(r["steps"]) for r in rows if r["steps"] is not None)
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": int(row["steps"]),
                "unit": "steps",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        result = _base_response(user_id, sd, ed, readings)
        result["summary"] = {"total_steps": total_steps}
        return result

    async def get_energy_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                'SELECT start_ts, end_ts, kcal, "basalEnergyBurned", source, device_id FROM energy_points '
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "active_energy": float(row["kcal"]) if row["kcal"] is not None else None,
                "basal_energy": float(row["basalEnergyBurned"]) if row["basalEnergyBurned"] is not None else None,
                "unit": "kcal",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_distance_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, meters, source, device_id FROM distance_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": float(row["meters"]),
                "unit": "meters",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)

    async def get_sleep_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, stage, source, device_id FROM sleep_segments "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()

        sleep_by_stage: Dict[str, float] = {"deep": 0, "light": 0, "rem": 0, "awake": 0}
        for row in rows:
            if row["end_ts"] and row["start_ts"]:
                duration_hours = (row["end_ts"] - row["start_ts"]).total_seconds() / 3600
                stage = "light" if row["stage"] == "core" else row["stage"]
                if stage in sleep_by_stage:
                    sleep_by_stage[stage] += duration_hours

        total_sleep_hours = sum(sleep_by_stage.values())
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "stage": "light" if row["stage"] == "core" else row["stage"],
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return {
            "user_id": user_id,
            "start_date": sd,
            "end_date": ed,
            "count": len(readings),
            "summary": {
                "total_sleep_hours": round(total_sleep_hours, 2),
                "sleep_breakdown": {
                    "deep_hours": round(sleep_by_stage["deep"], 2),
                    "light_hours": round(sleep_by_stage["light"], 2),
                    "rem_hours": round(sleep_by_stage["rem"], 2),
                    "awake_hours": round(sleep_by_stage["awake"], 2),
                },
            },
            "readings": readings,
        }

    async def get_temperature_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        sd, ed, start_utc, end_utc = _resolve_date_range(start_date, end_date, timezone_str)
        eff = _effective_limit(limit)
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT start_ts, end_ts, celsius, source, device_id FROM body_temperature_points "
                "WHERE user_id=%s AND start_ts>=%s AND start_ts<%s ORDER BY start_ts ASC LIMIT %s",
                (user_id, start_utc, end_utc, eff),
            )
            rows = await cur.fetchall()
        readings = [
            {
                "timestamp": row["start_ts"].isoformat(),
                "end_timestamp": _fmt_ts(row, "end_ts"),
                "value": float(row["celsius"]),
                "unit": "°C",
                "source": row["source"],
                "device_id": row["device_id"],
            }
            for row in rows
        ]
        return _base_response(user_id, sd, ed, readings)
