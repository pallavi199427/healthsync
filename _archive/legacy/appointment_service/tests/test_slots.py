from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import AsyncMock

import pytest

from src.utils.time_utils import IST


class TestTimeUtils:
    def test_parse_slot_time_am_pm(self):
        from src.utils.time_utils import parse_slot_time
        dt = parse_slot_time("2099-06-01", "02:00 PM")
        assert dt.hour == 14
        assert dt.minute == 0
        assert dt.tzinfo is not None

    def test_parse_slot_time_iso(self):
        from src.utils.time_utils import parse_slot_time
        dt = parse_slot_time("2099-06-01", "2099-06-01T14:00:00+05:30")
        assert dt.hour == 14

    def test_format_time(self):
        from src.utils.time_utils import format_time
        dt = datetime(2099, 6, 1, 14, 0, tzinfo=IST)
        assert format_time(dt) == "02:00 PM"

    def test_to_ist_from_utc(self):
        from src.utils.time_utils import to_ist
        from dateutil.tz import UTC
        utc_dt = datetime(2099, 6, 1, 8, 30, tzinfo=UTC)  # 8:30 UTC = 14:00 IST
        ist_dt = to_ist(utc_dt)
        assert ist_dt.hour == 14
        assert ist_dt.minute == 0

    def test_now_ist_is_timezone_aware(self):
        from src.utils.time_utils import now_ist
        now = now_ist()
        assert now.tzinfo is not None


class TestFreeSlots:
    def test_get_slots_no_busy(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        tomorrow = (datetime.now(IST) + timedelta(days=1)).strftime("%Y-%m-%d")
        mock_db_conn.fetchrow = AsyncMock(return_value={"calendar_id": sample_calendar_id})
        mock_google_service.freebusy().query().execute.return_value = {
            "calendars": {sample_calendar_id: {"busy": []}}
        }
        mock_google_service.events().list().execute.return_value = {"items": []}

        response = client.get(f"/v1/appointments/slots?doctor_id=doctor-001&date={tomorrow}&duration=60")

        assert response.status_code == 200
        data = response.json()
        assert data["ok"] is True
        # With default working hours 9AM-6PM and 60min slots → 9 slots
        if data["free_slots"]:
            assert len(data["free_slots"][0]["slots"]) == 9

    def test_get_slots_missing_doctor_id(self, client):
        response = client.get("/v1/appointments/slots?date=2099-06-01")
        assert response.status_code == 422

    def test_get_slots_invalid_duration(self, client, mock_db_conn, sample_calendar_id):
        mock_db_conn.fetchrow = AsyncMock(return_value={"calendar_id": sample_calendar_id})
        # duration must be ge=15
        response = client.get("/v1/appointments/slots?doctor_id=doctor-001&duration=5")
        assert response.status_code == 422
