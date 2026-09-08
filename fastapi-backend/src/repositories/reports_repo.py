from __future__ import annotations

import json
import logging
import psycopg.rows
from datetime import date
from typing import Any, Dict, List

from .base import BaseRepository

logger = logging.getLogger(__name__)


class ReportsRepository(BaseRepository):

    async def save_raw_report_xml(self, user_id: int, xml_data: str, report_date: date) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO user_reports (user_id, report_xml, report_json, report_date, generated_at)
                VALUES (%s, %s, '{}', %s, NOW())
                RETURNING id
                """,
                (user_id, xml_data, report_date),
            )
            row = await cur.fetchone()
            if row is None:
                raise ValueError("Failed to save report: no ID returned")
            return row["id"]

    async def get_report_list(self, user_id: int):
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, report_date, generated_at FROM user_reports
                WHERE user_id = %s
                  AND report_json IS NOT NULL
                  AND report_json::text NOT IN ('{}', 'null', '')
                ORDER BY report_date DESC NULLS LAST, generated_at DESC
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def update_report_json(self, report_id: int, report_json: Dict[str, Any]) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE user_reports
                SET report_json = %s, generated_at = NOW()
                WHERE id = %s
                """,
                (json.dumps(report_json), report_id),
            )

    async def get_cgm_active_dates(self, user_id: str) -> List[date]:
        sql = "SELECT DISTINCT ts::date as d FROM cgm_points WHERE user_id = %s ORDER BY d"
        async with self.conn.cursor() as cur:
            await cur.execute(sql, (user_id,))
            rows = await cur.fetchall()
        return [r["d"] for r in rows if r["d"]]

    async def get_cgm_sensor_sessions(self, user_id: str) -> List[Dict[str, Any]]:
        sql = """
            SELECT
                sensor_serial,
                vendor,
                session_started_at::date AS start_date,
                LEAST(expires_at, NOW())::date AS end_date
            FROM cgm_sensors
            WHERE user_id = %s
              AND session_started_at IS NOT NULL
            ORDER BY session_started_at ASC
        """
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(sql, (int(user_id),))
            rows = await cur.fetchall()
        return [
            {
                "sensor_serial": r["sensor_serial"],
                "vendor": r["vendor"] or "Unknown",
                "start": r["start_date"].isoformat(),
                "end": r["end_date"].isoformat(),
            }
            for r in rows
            if r["start_date"] and r["end_date"] and r["end_date"] >= r["start_date"]
        ]

    async def get_daily_metrics_for_range(self, user_id: str, start_ymd: int, end_ymd: int) -> List[Dict[str, Any]]:
        sql = """
            SELECT date_yyyymmdd, steps_total, carbs_total_g, energy_intake_total_kcal
            FROM daily_metrics
            WHERE user_id = %s AND date_yyyymmdd BETWEEN %s AND %s
            ORDER BY date_yyyymmdd ASC
        """
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(sql, (user_id, start_ymd, end_ymd))
            return await cur.fetchall()
