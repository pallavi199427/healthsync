from __future__ import annotations

import logging

from psycopg import AsyncConnection

from ...exceptions import DoctorNotFoundError, ValidationError

logger = logging.getLogger(__name__)


async def get_calendar_id(doctor_id: str, conn: AsyncConnection) -> str:
    """Resolves doctor_id → calendar_id from the staff table."""
    try:
        numeric_doctor_id = int(doctor_id)
    except (TypeError, ValueError) as e:
        raise ValidationError(f"doctor_id must be a valid integer, got '{doctor_id}'.") from e

    async with conn.cursor() as cur:
        await cur.execute("SELECT calendar_id FROM staff WHERE id = %s", (numeric_doctor_id,))
        row = await cur.fetchone()
    if not row or not row["calendar_id"]:
        raise DoctorNotFoundError(
            f"No calendar found for doctor '{doctor_id}'.",
            details={"doctor_id": doctor_id},
        )
    return row["calendar_id"]


async def get_all_calendar_ids(conn: AsyncConnection) -> list[dict]:
    """Returns all doctors that have a calendar configured. Used by the upcoming-events endpoint."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id AS doctor_id, calendar_id FROM staff WHERE calendar_id IS NOT NULL"
        )
        rows = await cur.fetchall()
    return [dict(r) for r in rows]
