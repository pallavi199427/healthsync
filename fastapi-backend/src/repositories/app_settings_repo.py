from __future__ import annotations

import psycopg.rows

from .base import BaseRepository


class AppSettingsRepository(BaseRepository):

    async def get_all(self) -> dict[str, str]:
        async with self.conn.cursor() as cur:
            await cur.execute("SELECT key, value FROM app_settings")
            rows = await cur.fetchall()
            return {key: value for key, value in rows}

    async def set(self, key: str, value: str, updated_by: str) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO app_settings (key, value, updated_by, updated_at)
                VALUES (%s, %s, %s, now())
                ON CONFLICT (key) DO UPDATE
                    SET value = EXCLUDED.value,
                        updated_by = EXCLUDED.updated_by,
                        updated_at = now()
                """,
                (key, value, updated_by),
            )

    async def get_one(self, key: str) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT key, value, updated_at, updated_by FROM app_settings WHERE key = %s",
                (key,),
            )
            return await cur.fetchone()
