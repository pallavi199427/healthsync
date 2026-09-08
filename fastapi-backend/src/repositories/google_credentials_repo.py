from __future__ import annotations

import psycopg.rows

from ..crypto import decrypt, encrypt
from .base import BaseRepository

_ROW_ID = "google_calendar"


class GoogleCredentialsRepository(BaseRepository):

    async def get(self) -> str | None:
        """Returns the decrypted credential JSON, or None if never set."""
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT ciphertext FROM google_credentials WHERE id = %s", (_ROW_ID,)
            )
            row = await cur.fetchone()
        if not row:
            return None
        return decrypt(row["ciphertext"])

    async def set(self, credential_json: str, updated_by: str) -> None:
        ciphertext = encrypt(credential_json)
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO google_credentials (id, ciphertext, updated_by, updated_at)
                VALUES (%s, %s, %s, now())
                ON CONFLICT (id) DO UPDATE
                    SET ciphertext = EXCLUDED.ciphertext,
                        updated_by = EXCLUDED.updated_by,
                        updated_at = now()
                """,
                (_ROW_ID, ciphertext, updated_by),
            )

    async def get_metadata(self) -> dict | None:
        """Returns {updated_at, updated_by} only — never the ciphertext or plaintext."""
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT updated_at, updated_by FROM google_credentials WHERE id = %s",
                (_ROW_ID,),
            )
            return await cur.fetchone()
