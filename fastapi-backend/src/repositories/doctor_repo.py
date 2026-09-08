from __future__ import annotations

import logging

from psycopg import AsyncConnection

from ..exceptions import DoctorNotFoundError

logger = logging.getLogger(__name__)


async def get_calendar_id(doctor_id: str, conn: AsyncConnection) -> str:
    """
    Resolves doctor_id → calendar_id by querying the staff table.
    Raises DoctorNotFoundError if no calendar is configured for the doctor.
    """
    async with conn.cursor() as cur:
        await cur.execute("SELECT calendar_id FROM staff WHERE id = %s", (doctor_id,))
        row = await cur.fetchone()
    if not row or not row["calendar_id"]:
        raise DoctorNotFoundError(
            f"No calendar found for doctor '{doctor_id}'. "
            "Ensure the doctor exists and has a calendar configured.",
            details={"doctor_id": doctor_id},
        )
    return row["calendar_id"]


async def get_all_calendar_ids(conn: AsyncConnection) -> list[dict]:
    """
    Returns all doctors with a configured calendar_id.
    Used by the upcoming events scheduler.
    """
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id as doctor_id, calendar_id FROM staff WHERE calendar_id IS NOT NULL"
        )
        rows = await cur.fetchall()
    return [dict(r) for r in rows]
