from __future__ import annotations

import json
from datetime import datetime

import psycopg.rows

from .base import BaseRepository


class CronRunHistoryRepository(BaseRepository):

    async def record_run(
        self,
        job_id: str,
        started_at: datetime,
        finished_at: datetime,
        status: str,
        details: dict | None = None,
    ) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO cron_run_history (job_id, started_at, finished_at, status, details)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (job_id, started_at, finished_at, status, json.dumps(details) if details else None),
            )

    async def get_latest(self, job_id: str) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT job_id, started_at, finished_at, status, details
                FROM cron_run_history
                WHERE job_id = %s
                ORDER BY started_at DESC
                LIMIT 1
                """,
                (job_id,),
            )
            return await cur.fetchone()
