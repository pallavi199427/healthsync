from __future__ import annotations

from datetime import datetime

import psycopg.rows
from psycopg import AsyncConnection

from .base import BaseRepository

# Shared column list for SELECT/RETURNING — email_verified is derived (not a
# stored column) so API consumers get a boolean rather than needing to know
# NULL-means-unverified is the internal representation.
_STAFF_COLUMNS = (
    "id, email, full_name, role, is_active, "
    "(email_verified_at IS NOT NULL) AS email_verified, created_at"
)


class StaffRepository(BaseRepository):

    async def create_staff(
        self,
        email: str,
        password_hash: str,
        full_name: str,
        role: str,
        is_active: bool = True,
        email_verified_at: datetime | None = None,
    ) -> dict:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                INSERT INTO staff (email, password_hash, full_name, role, is_active, email_verified_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING {_STAFF_COLUMNS}
                """,
                (email, password_hash, full_name, role, is_active, email_verified_at),
            )
            return await cur.fetchone()

    async def list_pending_staff(self) -> list[dict]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"SELECT {_STAFF_COLUMNS} "
                "FROM staff WHERE is_active = false AND email_verified_at IS NOT NULL "
                "ORDER BY created_at"
            )
            return await cur.fetchall()

    async def get_top_priority_doctor_id(self) -> int | None:
        """
        Returns the id of the active doctor with the lowest (highest-priority)
        assignment_priority, for auto-assigning a newly self-signed-up patient.
        Returns None if no doctor currently has a priority set — callers should
        treat that as "leave unassigned," not an error.
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id FROM staff
                WHERE role = 'doctor' AND is_active AND assignment_priority IS NOT NULL
                ORDER BY assignment_priority ASC
                LIMIT 1
                """
            )
            row = await cur.fetchone()
            return row[0] if row else None

    async def get_staff_by_email(self, email: str) -> dict | None:
        # Needs password_hash (for verify_password) and the raw
        # email_verified_at timestamp (login checks IS NULL directly) — not
        # the derived _STAFF_COLUMNS boolean used by admin-facing list views.
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT id, email, password_hash, full_name, role, is_active, email_verified_at "
                "FROM staff WHERE email = %s",
                (email,),
            )
            return await cur.fetchone()

    async def list_staff(self) -> list[dict]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(f"SELECT {_STAFF_COLUMNS} FROM staff ORDER BY created_at")
            return await cur.fetchall()

    async def list_staff_by_role(self, role: str) -> list[dict]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                SELECT {_STAFF_COLUMNS}
                FROM staff WHERE role = %s AND is_active = true
                ORDER BY full_name
                """,
                (role,),
            )
            return await cur.fetchall()

    async def get_staff_by_id(self, staff_id: int) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"SELECT {_STAFF_COLUMNS} FROM staff WHERE id = %s",
                (staff_id,),
            )
            return await cur.fetchone()

    async def set_active(self, staff_id: int, is_active: bool) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                UPDATE staff SET is_active = %s WHERE id = %s
                RETURNING {_STAFF_COLUMNS}
                """,
                (is_active, staff_id),
            )
            return await cur.fetchone()

    async def update_role(self, staff_id: int, role: str) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                UPDATE staff SET role = %s WHERE id = %s
                RETURNING {_STAFF_COLUMNS}
                """,
                (role, staff_id),
            )
            return await cur.fetchone()

    async def set_email_verified(self, staff_id: int) -> dict | None:
        """
        Idempotent at the DB level: the WHERE guard means a replayed/duplicate
        verification click is a no-op (returns None) rather than re-stamping
        the timestamp — callers should treat None here as "already verified,"
        not "not found," and look the staff row up separately if they need to
        distinguish those two cases.
        """
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                UPDATE staff SET email_verified_at = now()
                WHERE id = %s AND email_verified_at IS NULL
                RETURNING {_STAFF_COLUMNS}
                """,
                (staff_id,),
            )
            return await cur.fetchone()

    async def update_password_hash(self, staff_id: int, password_hash: str) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                UPDATE staff SET password_hash = %s WHERE id = %s
                RETURNING {_STAFF_COLUMNS}
                """,
                (password_hash, staff_id),
            )
            return await cur.fetchone()
