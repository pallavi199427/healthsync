from __future__ import annotations

import logging
from datetime import date

from psycopg import AsyncConnection

from ..schemas.appointments import AppointmentItem

logger = logging.getLogger(__name__)


async def upsert_appointment(conn: AsyncConnection, item: AppointmentItem, calendar_id: str) -> None:
    """
    Insert a new appointment row or update it on google_event_id conflict.
    Called after every successful Google Calendar events().insert() or reschedule.
    """
    async with conn.cursor() as cur:
        await cur.execute(
            """
            INSERT INTO appointments
                (google_event_id, calendar_id, doctor_id, patient_id,
                 title, description, appt_date, start_time, end_time, status, updated_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'confirmed', NOW())
            ON CONFLICT (google_event_id) DO UPDATE SET
                status      = 'confirmed',
                start_time  = EXCLUDED.start_time,
                end_time    = EXCLUDED.end_time,
                appt_date   = EXCLUDED.appt_date,
                title       = EXCLUDED.title,
                description = EXCLUDED.description,
                updated_at  = NOW()
            """,
            (
                item.appointment_id,
                calendar_id,
                item.doctor_id,
                item.patient_id,
                item.title,
                item.description,
                item.date,           # "YYYY-MM-DD" string — Postgres casts to DATE
                item.start_time,
                item.end_time,
            ),
        )
    logger.debug("DB upsert: appointment %s", item.appointment_id)


async def mark_cancelled(conn: AsyncConnection, google_event_id: str) -> None:
    """Mark an appointment row as cancelled. Called after Google Calendar events().delete()."""
    async with conn.cursor() as cur:
        await cur.execute(
            "UPDATE appointments SET status = 'cancelled', updated_at = NOW() WHERE google_event_id = %s",
            (google_event_id,),
        )
    logger.debug("DB cancel: appointment %s", google_event_id)


async def get_by_event_id(conn: AsyncConnection, google_event_id: str, doctor_id: str) -> AppointmentItem | None:
    """Fetch a single appointment from the local cache. Returns None if not found."""
    async with conn.cursor() as cur:
        await cur.execute(
            """
            SELECT google_event_id, doctor_id, patient_id, title, description,
                   appt_date::text AS appt_date, start_time, end_time, status
            FROM appointments
            WHERE google_event_id = %s AND doctor_id = %s AND status = 'confirmed'
            """,
            (google_event_id, doctor_id),
        )
        row = await cur.fetchone()
    if not row:
        return None
    return AppointmentItem(
        appointment_id=row["google_event_id"],
        doctor_id=row["doctor_id"],
        patient_id=row["patient_id"],
        title=row["title"],
        description=row["description"],
        date=row["appt_date"],
        start_time=row["start_time"],
        end_time=row["end_time"],
    )


async def list_by_doctor(
    conn: AsyncConnection,
    doctor_id: str,
    patient_id: str | None = None,
    date_str: str | None = None,
    include_past: bool = False,
) -> list[AppointmentItem]:
    """
    Query local cache. Used as fallback when Google Calendar is unreachable.
    Mirrors the filter logic of appointment_service.list_appointments().
    """
    clauses = ["doctor_id = %s", "status = 'confirmed'"]
    params: list = [doctor_id]

    if patient_id:
        clauses.append("patient_id = %s")
        params.append(patient_id)

    if date_str:
        clauses.append("appt_date = %s")
        params.append(date_str)
    elif not include_past:
        clauses.append("appt_date >= CURRENT_DATE")

    where = " AND ".join(clauses)
    async with conn.cursor() as cur:
        await cur.execute(
            f"""
            SELECT google_event_id, doctor_id, patient_id, title, description,
                   appt_date::text AS appt_date, start_time, end_time
            FROM appointments
            WHERE {where}
            ORDER BY appt_date, start_time
            """,
            params,
        )
        rows = await cur.fetchall()

    return [
        AppointmentItem(
            appointment_id=r["google_event_id"],
            doctor_id=r["doctor_id"],
            patient_id=r["patient_id"],
            title=r["title"],
            description=r["description"],
            date=r["appt_date"],
            start_time=r["start_time"],
            end_time=r["end_time"],
        )
        for r in rows
    ]
