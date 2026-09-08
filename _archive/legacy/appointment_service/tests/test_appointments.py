from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.utils.time_utils import IST


@pytest.fixture
def tomorrow():
    return (datetime.now(IST) + timedelta(days=1)).strftime("%Y-%m-%d")


def _setup_calendar_lookup(mock_db_conn, calendar_id):
    """Helper: make cursor.fetchone return the calendar_id row."""
    conn, cur = mock_db_conn
    cur.fetchone = AsyncMock(return_value={"calendar_id": calendar_id})


class TestBookAppointment:
    def test_book_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id, tomorrow):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        # Overlap check returns no events
        mock_google_service.events().list().execute.return_value = {"items": []}
        # Insert returns a new event
        mock_google_service.events().insert().execute.return_value = {
            "id": "new_event_123",
            "summary": "Consultation",
            "start": {"dateTime": f"{tomorrow}T10:00:00+05:30"},
            "end": {"dateTime": f"{tomorrow}T11:00:00+05:30"},
        }

        response = client.post("/v1/appointments", json={
            "doctor_id": "doctor-001",
            "patient_id": "patient-999",
            "date": tomorrow,
            "start": "10:00 AM",
            "end": "11:00 AM",
            "title": "Consultation",
            "description": "Regular checkup",
        })

        assert response.status_code == 201, response.text
        data = response.json()
        assert data["ok"] is True
        assert data["status"] == "confirmed"
        assert data["appointment_id"] == "new_event_123"

    def test_book_past_date_rejected(self, client, mock_db_conn, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)

        response = client.post("/v1/appointments", json={
            "doctor_id": "doctor-001",
            "patient_id": "patient-999",
            "date": "2020-01-01",
            "start": "10:00 AM",
            "end": "11:00 AM",
            "title": "Consultation",
            "description": "Test",
        })

        assert response.status_code == 400, response.text
        assert response.json()["error"] == "past_date"

    def test_book_missing_fields_rejected(self, client):
        response = client.post("/v1/appointments", json={"doctor_id": "doctor-001"})
        assert response.status_code == 422
        assert response.json()["error"] == "validation_error"

    def test_book_doctor_not_found(self, client, mock_db_conn):
        conn, cur = mock_db_conn
        cur.fetchone = AsyncMock(return_value=None)

        response = client.post("/v1/appointments", json={
            "doctor_id": "nonexistent",
            "patient_id": "patient-999",
            "date": "2099-01-01",
            "start": "10:00 AM",
            "end": "11:00 AM",
            "title": "Consultation",
            "description": "Test",
        })

        assert response.status_code == 404, response.text
        assert response.json()["error"] == "doctor_not_found"

    def test_book_invalid_time_format(self, client, mock_db_conn, sample_calendar_id, tomorrow):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)

        response = client.post("/v1/appointments", json={
            "doctor_id": "doctor-001",
            "patient_id": "patient-999",
            "date": tomorrow,
            "start": "10:00",       # missing AM/PM
            "end": "11:00 AM",
            "title": "Consultation",
            "description": "Test",
        })

        assert response.status_code == 422


class TestGetFreeSlots:
    def test_get_slots_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id, tomorrow):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.freebusy().query().execute.return_value = {
            "calendars": {sample_calendar_id: {"busy": []}}
        }
        mock_google_service.events().list().execute.return_value = {"items": []}

        response = client.get(f"/v1/appointments/slots?doctor_id=doctor-001&date={tomorrow}")

        assert response.status_code == 200, response.text
        data = response.json()
        assert data["ok"] is True
        assert "free_slots" in data

    def test_get_slots_missing_doctor_id(self, client):
        response = client.get("/v1/appointments/slots?date=2099-06-01")
        assert response.status_code == 422

    def test_get_slots_invalid_date(self, client, mock_db_conn, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        response = client.get("/v1/appointments/slots?doctor_id=doctor-001&date=not-a-date")
        assert response.status_code == 422

    def test_get_slots_invalid_duration(self, client, mock_db_conn, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        # duration must be ge=15
        response = client.get("/v1/appointments/slots?doctor_id=doctor-001&duration=5")
        assert response.status_code == 422


class TestCancelAppointment:
    def test_cancel_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id, sample_event):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().get().execute.return_value = sample_event
        mock_google_service.events().delete().execute.return_value = None

        response = client.delete("/v1/appointments/event_abc123?doctor_id=doctor-001")

        assert response.status_code == 200, response.text
        assert response.json()["ok"] is True

    def test_cancel_not_found(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        from googleapiclient.errors import HttpError
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_response = MagicMock()
        mock_response.status = 404
        mock_google_service.events().get().execute.side_effect = HttpError(
            resp=mock_response, content=b"Not Found"
        )

        response = client.delete("/v1/appointments/nonexistent?doctor_id=doctor-001")
        assert response.status_code == 404, response.text
        assert response.json()["error"] == "not_found"


class TestListAppointments:
    def test_list_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id, sample_event):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": [sample_event]}

        response = client.get("/v1/appointments?doctor_id=doctor-001")
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["ok"] is True
        assert isinstance(data["appointments"], list)
        assert data["total"] >= 0

    def test_list_filter_by_patient(self, client, mock_db_conn, mock_google_service, sample_calendar_id, sample_event):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": [sample_event]}

        response = client.get("/v1/appointments?doctor_id=doctor-001&patient_id=patient-999")
        assert response.status_code == 200, response.text

    def test_list_missing_doctor_id(self, client):
        response = client.get("/v1/appointments")
        assert response.status_code == 422
