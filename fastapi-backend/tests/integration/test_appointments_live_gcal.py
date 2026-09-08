"""
Opt-in end-to-end test against a real Google Calendar (dev credentials).

Skipped by default. To run:

    cd fastapi-backend
    RUN_LIVE_GCAL_TESTS=1 pytest tests/integration/test_appointments_live_gcal.py -v

Prerequisites:
- Real Google service account credentials configured via GOOGLE_SERVICE_ACCOUNT_JSON
  or GOOGLE_SERVICE_ACCOUNT_FILE (see fastapi-backend/credentials/dev/google-calendar.json).
- A reachable Redis instance (REDIS_URL).
- LIVE_GCAL_TEST_CALENDAR_ID set to a real Google Calendar id the service account
  has write access to (use a disposable/dev calendar — this test creates and
  deletes a real event on it).
"""
from __future__ import annotations

import os
from datetime import datetime, timedelta

import pytest

from src.appointments.utils.time_utils import IST
from src.appointments.services import appointment_service
from src.exceptions import NotFoundError

pytestmark = pytest.mark.skipif(
    not os.environ.get("RUN_LIVE_GCAL_TESTS"),
    reason="Requires real Google Calendar dev credentials; set RUN_LIVE_GCAL_TESTS=1 to run",
)

CALENDAR_ID = os.environ.get("LIVE_GCAL_TEST_CALENDAR_ID", "")


@pytest.mark.asyncio
async def test_book_list_get_cancel_round_trip_against_real_gcal():
    if not CALENDAR_ID:
        pytest.skip("LIVE_GCAL_TEST_CALENDAR_ID is not set")

    future = datetime.now(IST) + timedelta(days=3)
    date_str = future.strftime("%Y-%m-%d")
    doctor_id = "live-test-doctor"
    patient_id = "live-test-patient"

    appointment = await appointment_service.book_appointment(
        calendar_id=CALENDAR_ID,
        doctor_id=doctor_id,
        patient_id=patient_id,
        date_str=date_str,
        start="09:00 AM",
        end="09:30 AM",
        title="[live-test] HealthSync appointment test",
        description="Created by test_appointments_live_gcal.py — safe to delete.",
        conn=None,
    )

    try:
        fetched, from_cache = await appointment_service.get_appointment(
            calendar_id=CALENDAR_ID,
            doctor_id=doctor_id,
            appointment_id=appointment.appointment_id,
            conn=None,
        )
        assert from_cache is False
        assert fetched.appointment_id == appointment.appointment_id
        assert fetched.patient_id == patient_id

        items, from_cache = await appointment_service.list_appointments(
            calendar_id=CALENDAR_ID,
            doctor_id=doctor_id,
            patient_id=patient_id,
            date_str=date_str,
            conn=None,
        )
        assert from_cache is False
        assert any(item.appointment_id == appointment.appointment_id for item in items)
    finally:
        await appointment_service.cancel_appointment(
            calendar_id=CALENDAR_ID,
            appointment_id=appointment.appointment_id,
            conn=None,
        )

    with pytest.raises(NotFoundError):
        await appointment_service.get_appointment(
            calendar_id=CALENDAR_ID,
            doctor_id=doctor_id,
            appointment_id=appointment.appointment_id,
            conn=None,
        )
