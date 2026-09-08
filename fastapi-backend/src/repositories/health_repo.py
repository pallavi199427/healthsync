from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional, Set

import psycopg.rows

from .base import BaseRepository
from .ingest_repo import IngestRepository
from .vitals_readings_repo import VitalsReadingsRepository
from .reports_repo import ReportsRepository

logger = logging.getLogger(__name__)


def clean_numbers(obj: Any) -> Any:
    if isinstance(obj, float):
        return round(obj, 2)
    elif isinstance(obj, dict):
        return {k: clean_numbers(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [clean_numbers(i) for i in obj]
    return obj


async def get_activity_for_days(conn, user_id: str, days: List[int]) -> Dict[int, List[Dict[str, Any]]]:
    sql = """
    SELECT
        user_id, start_ts, end_ts, kcal, "basalEnergyBurned", updated_at,
        to_char(start_ts, 'YYYYMMDD')::int AS date_yyyymmdd
    FROM energy_points
    WHERE user_id = %s
      AND to_char(start_ts, 'YYYYMMDD')::int = ANY(%s::int[])
    ORDER BY start_ts ASC
    """
    async with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        await cur.execute(sql, (user_id, days))
        rows = await cur.fetchall()

    grouped: Dict[int, List[Dict[str, Any]]] = {}
    for row in rows:
        day = row["date_yyyymmdd"]
        grouped.setdefault(day, []).append(row)
    return grouped


class HealthRepository(BaseRepository):
    """
    Composed repository for all health data operations.
    Delegates to focused sub-repositories while keeping a single public interface
    so existing callers require no changes.
    """

    def __init__(self, conn):
        super().__init__(conn)
        self._ingest = IngestRepository(conn)
        self._readings = VitalsReadingsRepository(conn)
        self._reports = ReportsRepository(conn)

    # ---------- Ingest ----------

    async def ingest_raw(self, user_id: str, samples: List[Dict[str, Any]], now: int) -> Set[int]:
        return await self._ingest.ingest_raw(user_id, samples, now)

    async def upsert_metrics(self, user_id: str, rows: List[Dict[str, Any]]) -> None:
        return await self._ingest.upsert_metrics(user_id, rows)

    # ---------- Daily Metrics ----------

    NON_METRIC_COLUMNS = {"user_id", "date_yyyymmdd", "version", "updated_at"}

    async def get_metrics_for_days(
        self,
        user_id: str,
        days: Optional[List[int]] = None,
        since_unix: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        from ..energy_metrics import build_energy_metrics

        conditions = ["user_id = %s"]
        params: list = [user_id]

        if days:
            conditions.append("date_yyyymmdd = ANY(%s)")
            params.append(days)
        if since_unix:
            conditions.append("updated_at >= to_timestamp(%s / 1000.0)")
            params.append(since_unix)

        sql = f"""
            SELECT * FROM daily_metrics
            WHERE {" AND ".join(conditions)}
            ORDER BY date_yyyymmdd, updated_at DESC
        """

        async with self.conn.cursor() as cur:
            await cur.execute(sql, params)
            rows = await cur.fetchall()

        days_list = [row["date_yyyymmdd"] for row in rows]

        from .nutrition_repo import NutritionRepository
        nutrition_repo = NutritionRepository(self.conn)
        meals_by_day = await nutrition_repo.get_meals_for_days(user_id, days_list)
        activities_by_day = await get_activity_for_days(self.conn, user_id, days_list)

        result: List[Dict[str, Any]] = []
        for row in rows:
            date_val = row["date_yyyymmdd"]
            updated_at = row["updated_at"]

            for metric, value in row.items():
                if metric not in self.NON_METRIC_COLUMNS:
                    result.append({
                        "dateYYYYMMDD": date_val,
                        "metric": metric,
                        "value": clean_numbers(value),
                        "version": row.get("version"),
                        "updatedAt": updated_at,
                    })

            meals_for_day = meals_by_day.get(date_val, [])
            activities_for_day = activities_by_day.get(date_val, [])
            energy_row = await build_energy_metrics(row, meals=meals_for_day, activities=activities_for_day, repo=self, user_id=user_id)
            result.append(clean_numbers(energy_row))

        return result

    # ---------- Readings ----------

    async def get_glucose_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_glucose_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_heart_rate_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_heart_rate_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_hrv_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_hrv_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_spo2_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_spo2_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_respiratory_rate_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_respiratory_rate_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_blood_pressure_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_blood_pressure_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_steps_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_steps_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_energy_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_energy_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_distance_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_distance_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_sleep_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_sleep_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_temperature_readings(self, user_id, start_date=None, end_date=None, limit=None, timezone_str=None):
        return await self._readings.get_temperature_readings(user_id, start_date, end_date, limit, timezone_str)

    # ---------- Reports & CGM ----------

    async def save_raw_report_xml(self, user_id: int, xml_data: str, report_date) -> int:
        return await self._reports.save_raw_report_xml(user_id, xml_data, report_date)

    async def get_report_list(self, user_id: int):
        return await self._reports.get_report_list(user_id)

    async def update_report_json(self, report_id: int, report_json: Dict[str, Any]) -> None:
        return await self._reports.update_report_json(report_id, report_json)

    async def get_cgm_active_dates(self, user_id: str):
        return await self._reports.get_cgm_active_dates(user_id)

    async def get_cgm_sensor_sessions(self, user_id: str):
        return await self._reports.get_cgm_sensor_sessions(user_id)

    async def get_daily_metrics_for_range(self, user_id: str, start_ymd: int, end_ymd: int):
        return await self._reports.get_daily_metrics_for_range(user_id, start_ymd, end_ymd)
