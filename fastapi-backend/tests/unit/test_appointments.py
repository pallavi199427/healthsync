from __future__ import annotations

import json
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from googleapiclient.errors import HttpError
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.db import get_db
from src.routes.deps import require_staff_actor
from src.appointments.utils.time_utils import IST


def _http_error(status: int) -> HttpError:
    resp = MagicMock()
    resp.status = status
    return HttpError(resp, b"{}")


@pytest.fixture
def mock_google_service():
    svc = MagicMock()
    svc.events.return_value = svc
    svc.list.return_value = svc
    svc.get.return_value = svc
    svc.insert.return_value = svc
    svc.delete.return_value = svc
    svc.execute.return_value = {}
    return svc


@pytest.fixture
def mock_redis():
    redis = AsyncMock()
    redis.set = AsyncMock(return_value=True)
    redis.delete = AsyncMock(return_value=1)
    redis.get = AsyncMock(return_value=None)
    return redis


@pytest.fixture
def mock_conn():
    conn = AsyncMock()
    cur = AsyncMock()
    cur.fetchone = AsyncMock(return_value={"calendar_id": "cal-abc@group.calendar.google.com"})
    cur.fetchall = AsyncMock(return_value=[])
    cur.execute = AsyncMock()
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=cur)
    return conn, cur


@pytest.fixture
async def appt_client(mock_google_service, mock_redis, mock_conn):
    conn, _cur = mock_conn
    app = create_app()

    async def _override_get_db():
        yield conn

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff_actor] = lambda: "staff:doctor-001:doctor"

    with patch(
        "src.appointments.services.appointment_service.get_google_service",
        return_value=mock_google_service,
    ), patch(
        "src.appointments.services.slot_service.get_google_service",
        return_value=mock_google_service,
    ), patch(
        "src.appointments.routes.appointments.get_redis",
        return_value=mock_redis,
    ), patch(
        "src.appointments.core.lock.get_redis",
        return_value=mock_redis,
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            yield client, mock_google_service, mock_redis, conn, _cur

    app.dependency_overrides.clear()


def _future_date() -> str:
    return (datetime.now(IST) + timedelta(days=1)).strftime("%Y-%m-%d")


def _book_body(**overrides) -> dict:
    body = {
        "doctor_id": "1",
        "patient_id": "patient-999",
        "date": _future_date(),
        "start": "02:00 PM",
        "end": "03:00 PM",
        "title": "Consultation",
        "description": "Routine checkup",
    }
    body.update(overrides)
    return body


def _gcal_event(event_id="event_abc123", patient_id="patient-999") -> dict:
    date_str = _future_date()
    return {
        "id": event_id,
        "summary": "Consultation",
        "description": "Routine checkup",
        "start": {"dateTime": f"{date_str}T14:00:00+05:30"},
        "end": {"dateTime": f"{date_str}T15:00:00+05:30"},
        "transparency": "opaque",
        "extendedProperties": {"private": {"patient_id": patient_id}},
    }


@pytest.mark.asyncio
async def test_book_appointment_success(appt_client):
    client, gcal, _redis, _conn, cur = appt_client
    gcal.execute.side_effect = [
        {"items": []},  # overlap check
        _gcal_event(),  # insert
    ]

    resp = await client.post("/v1/appointments", json=_book_body())

    assert resp.status_code == 201
    data = resp.json()
    assert data["status"] == "confirmed"
    assert data["appointment_id"] == "event_abc123"
    gcal.insert.assert_called_once()
    cur.execute.assert_called()  # upsert_appointment wrote to DB


@pytest.mark.asyncio
async def test_book_appointment_past_date_rejected(appt_client):
    client, _gcal, _redis, _conn, _cur = appt_client
    past_date = (datetime.now(IST) - timedelta(days=1)).strftime("%Y-%m-%d")

    resp = await client.post("/v1/appointments", json=_book_body(date=past_date))

    assert resp.status_code == 400
    assert resp.json()["error"] == "past_date"


@pytest.mark.asyncio
async def test_book_appointment_end_before_start_rejected(appt_client):
    client, _gcal, _redis, _conn, _cur = appt_client

    resp = await client.post("/v1/appointments", json=_book_body(start="03:00 PM", end="02:00 PM"))

    assert resp.status_code == 409
    assert resp.json()["error"] == "slot_unavailable"


@pytest.mark.asyncio
async def test_book_appointment_overlap_rejected(appt_client):
    client, gcal, _redis, _conn, _cur = appt_client
    gcal.execute.return_value = {"items": [_gcal_event(event_id="existing_event")]}

    resp = await client.post("/v1/appointments", json=_book_body())

    assert resp.status_code == 409
    assert resp.json()["error"] == "slot_unavailable"
    gcal.insert.assert_not_called()


@pytest.mark.asyncio
async def test_book_appointment_idempotent_replay_skips_gcal(appt_client):
    client, gcal, redis, _conn, _cur = appt_client
    cached = {
        "ok": True,
        "appointment_id": "event_cached",
        "doctor_id": "1",
        "patient_id": "patient-999",
        "date": _future_date(),
        "start_time": "02:00 PM",
        "end_time": "03:00 PM",
        "title": "Consultation",
        "status": "confirmed",
        "message": "Your appointment has been successfully booked.",
    }
    redis.get = AsyncMock(return_value=json.dumps(cached))

    resp = await client.post("/v1/appointments", json=_book_body(idempotency_key="key-1"))

    assert resp.status_code == 201
    assert resp.json()["appointment_id"] == "event_cached"
    gcal.insert.assert_not_called()


@pytest.mark.asyncio
async def test_cancel_appointment_success(appt_client):
    client, gcal, _redis, _conn, cur = appt_client
    gcal.execute.side_effect = [_gcal_event(), {}]  # get, then delete

    resp = await client.request(
        "DELETE", "/v1/appointments/event_abc123", params={"doctor_id": "1"}
    )

    assert resp.status_code == 200
    assert resp.json()["ok"] is True
    gcal.delete.assert_called_once()
    cur.execute.assert_called()  # mark_cancelled wrote to DB


@pytest.mark.asyncio
async def test_cancel_appointment_not_found(appt_client):
    client, gcal, _redis, _conn, _cur = appt_client
    gcal.execute.side_effect = _http_error(404)

    resp = await client.request(
        "DELETE", "/v1/appointments/does-not-exist", params={"doctor_id": "1"}
    )

    assert resp.status_code == 404
    assert resp.json()["error"] == "not_found"


@pytest.mark.asyncio
async def test_reschedule_books_new_before_deleting_old(appt_client):
    client, gcal, _redis, _conn, _cur = appt_client
    calls: list[str] = []

    gcal.get.side_effect = lambda **kw: (calls.append("get"), gcal)[1]
    gcal.insert.side_effect = lambda **kw: (calls.append("insert"), gcal)[1]
    gcal.delete.side_effect = lambda **kw: (calls.append("delete"), gcal)[1]
    gcal.list.side_effect = lambda **kw: (calls.append("list"), gcal)[1]
    gcal.execute.side_effect = [
        _gcal_event(),  # old_event fetch
        {"items": []},  # overlap check for new slot
        _gcal_event(event_id="event_new"),  # new insert
        {},  # old event delete
    ]

    new_date = (datetime.now(IST) + timedelta(days=2)).strftime("%Y-%m-%d")
    resp = await client.put(
        "/v1/appointments/event_abc123/reschedule",
        params={"doctor_id": "1"},
        json={"date": new_date, "start": "04:00 PM", "end": "05:00 PM"},
    )

    assert resp.status_code == 200
    assert resp.json()["appointment_id"] == "event_new"
    assert calls.index("insert") < calls.index("delete")


@pytest.mark.asyncio
async def test_reschedule_survives_old_event_delete_failure(appt_client):
    client, gcal, _redis, _conn, _cur = appt_client
    gcal.execute.side_effect = [
        _gcal_event(),  # old_event fetch
        {"items": []},  # overlap check
        _gcal_event(event_id="event_new"),  # new insert
        _http_error(500),  # old event delete fails
    ]

    new_date = (datetime.now(IST) + timedelta(days=2)).strftime("%Y-%m-%d")
    resp = await client.put(
        "/v1/appointments/event_abc123/reschedule",
        params={"doctor_id": "1"},
        json={"date": new_date, "start": "04:00 PM", "end": "05:00 PM"},
    )

    assert resp.status_code == 200
    assert resp.json()["appointment_id"] == "event_new"


@pytest.mark.asyncio
async def test_list_appointments_from_gcal_no_cache_header(appt_client):
    client, gcal, _redis, _conn, _cur = appt_client
    gcal.execute.return_value = {"items": [_gcal_event()], "nextPageToken": None}

    resp = await client.get("/v1/appointments", params={"doctor_id": "1"})

    assert resp.status_code == 200
    assert "X-Data-Source" not in resp.headers
    assert resp.json()["total"] == 1


@pytest.mark.asyncio
async def test_list_appointments_falls_back_to_cache_on_gcal_failure(appt_client):
    client, gcal, _redis, _conn, cur = appt_client
    gcal.execute.side_effect = _http_error(503)
    cur.fetchall = AsyncMock(return_value=[
        {
            "google_event_id": "cached_event",
            "doctor_id": "1",
            "patient_id": "patient-999",
            "title": "Consultation",
            "description": "Routine checkup",
            "appt_date": _future_date(),
            "start_time": "02:00 PM",
            "end_time": "03:00 PM",
        }
    ])

    resp = await client.get("/v1/appointments", params={"doctor_id": "1"})

    assert resp.status_code == 200
    assert resp.headers["X-Data-Source"] == "local-cache"
    assert resp.json()["appointments"][0]["appointment_id"] == "cached_event"


@pytest.mark.asyncio
async def test_get_free_slots_success(appt_client):
    client, gcal, _redis, _conn, _cur = appt_client
    gcal.execute.return_value = {"items": [], "calendars": {}}

    resp = await client.get(
        "/v1/appointments/slots",
        params={"doctor_id": "1", "date": _future_date()},
    )

    assert resp.status_code == 200
    assert resp.json()["ok"] is True


@pytest.mark.asyncio
async def test_appointments_require_staff_auth():
    app = create_app()
    conn = AsyncMock()

    async def _override_get_db():
        yield conn

    app.dependency_overrides[get_db] = _override_get_db
    # require_staff_actor is intentionally NOT overridden here.

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/appointments", params={"doctor_id": "1"})

    assert resp.status_code == 401
    app.dependency_overrides.clear()
