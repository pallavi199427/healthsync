from __future__ import annotations

from unittest.mock import AsyncMock


def _setup_calendar_lookup(mock_db_conn, calendar_id):
    conn, cur = mock_db_conn
    cur.fetchone = AsyncMock(return_value={"calendar_id": calendar_id})


class TestSetAvailability:
    def test_set_availability_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": []}
        mock_google_service.events().insert().execute.return_value = {"id": "slot_1"}

        response = client.post("/v1/availability/doctor-001", json={
            "doctor_id": "doctor-001",
            "availability": [
                {
                    "date": "2099-06-01",
                    "available_slots": [
                        {"start": "09:00 AM", "end": "12:00 PM", "duration": 60}
                    ]
                }
            ]
        })

        assert response.status_code == 200, response.text
        assert response.json()["ok"] is True

    def test_set_full_day_unavailable(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": []}
        mock_google_service.events().insert().execute.return_value = {"id": "block_1"}

        response = client.post("/v1/availability/doctor-001", json={
            "doctor_id": "doctor-001",
            "availability": [
                {"date": "2099-06-02", "available_slots": "not available"}
            ]
        })

        assert response.status_code == 200, response.text
        assert response.json()["ok"] is True

    def test_doctor_id_mismatch_rejected(self, client, mock_db_conn, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)

        response = client.post("/v1/availability/doctor-001", json={
            "doctor_id": "doctor-WRONG",
            "availability": []
        })

        assert response.status_code == 422, response.text

    def test_invalid_date_format(self, client, mock_db_conn, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)

        response = client.post("/v1/availability/doctor-001", json={
            "doctor_id": "doctor-001",
            "availability": [
                {"date": "01-06-2099", "available_slots": []}
            ]
        })

        assert response.status_code == 422, response.text

    def test_edit_availability_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": []}
        mock_google_service.events().insert().execute.return_value = {"id": "slot_2"}

        response = client.put("/v1/availability/doctor-001", json={
            "doctor_id": "doctor-001",
            "availability": [
                {
                    "date": "2099-06-03",
                    "available_slots": [
                        {"start": "10:00 AM", "end": "05:00 PM", "duration": 30}
                    ]
                }
            ]
        })

        assert response.status_code == 200, response.text
        assert response.json()["ok"] is True


class TestGetAvailability:
    def test_get_availability_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": []}

        response = client.get(
            "/v1/availability/doctor-001?start_date=2099-06-01&end_date=2099-06-07"
        )

        assert response.status_code == 200, response.text
        data = response.json()
        assert data["ok"] is True
        assert data["doctor_id"] == "doctor-001"
        assert "availability" in data
        assert len(data["availability"]) == 7   # 7 days in range

    def test_get_availability_invalid_dates(self, client, mock_db_conn, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)

        response = client.get(
            "/v1/availability/doctor-001?start_date=bad-date&end_date=2099-06-07"
        )

        assert response.status_code == 422, response.text

    def test_get_week_pattern_success(self, client, mock_db_conn, mock_google_service, sample_calendar_id):
        _setup_calendar_lookup(mock_db_conn, sample_calendar_id)
        mock_google_service.events().list().execute.return_value = {"items": []}

        response = client.get("/v1/availability/doctor-001/week-pattern")
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["ok"] is True
        assert data["doctor_id"] == "doctor-001"
        assert "week_pattern" in data
