from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from src.utils.time_utils import IST


@pytest.fixture
def mock_google_service():
    """Returns a MagicMock replacing the Google Calendar service."""
    svc = MagicMock()
    # Make every chained call return a MagicMock by default
    svc.events.return_value = svc
    svc.calendars.return_value = svc
    svc.freebusy.return_value = svc
    svc.list.return_value = svc
    svc.get.return_value = svc
    svc.insert.return_value = svc
    svc.delete.return_value = svc
    svc.query.return_value = svc
    svc.execute.return_value = {}
    return svc


@pytest.fixture
def mock_db_conn():
    """Returns an AsyncMock for the DB connection."""
    conn = AsyncMock()
    cur = AsyncMock()
    cur.fetchone = AsyncMock(return_value=None)
    cur.fetchall = AsyncMock(return_value=[])
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=None)
    conn.cursor = MagicMock(return_value=cur)
    return conn, cur


@pytest.fixture
def client(mock_google_service, mock_db_conn):
    """
    TestClient with:
    - DB lifespan bypassed (no real Postgres needed)
    - get_db dependency overridden with mock connection
    - Google Calendar singleton replaced with mock
    """
    conn, cur = mock_db_conn

    # Bypass the DB pool lifespan entirely
    @asynccontextmanager
    async def _mock_lifespan(app):
        app.state.pool = None
        yield

    async def _override_get_db():
        yield conn

    with patch("src.app.db_lifespan", _mock_lifespan), \
         patch("src.core.google_client.get_google_service", return_value=mock_google_service), \
         patch("src.core.lock.get_redis") as mock_redis_factory:

        # Redis mock: lock always acquired, always released
        mock_redis = AsyncMock()
        mock_redis.set = AsyncMock(return_value=True)
        mock_redis.delete = AsyncMock(return_value=1)
        mock_redis_factory.return_value = mock_redis

        from src.app import create_app
        from src.db import get_db
        app = create_app()
        app.dependency_overrides[get_db] = _override_get_db

        with TestClient(app, raise_server_exceptions=False) as c:
            yield c


@pytest.fixture
def sample_calendar_id():
    return "test_calendar_abc123@group.calendar.google.com"


@pytest.fixture
def sample_doctor_id():
    return "doctor-001"


@pytest.fixture
def sample_patient_id():
    return "patient-999"


@pytest.fixture
def future_date():
    return (datetime.now(IST) + timedelta(days=1)).strftime("%Y-%m-%d")


@pytest.fixture
def future_datetime():
    return datetime.now(IST) + timedelta(days=1)


@pytest.fixture
def sample_event(future_datetime, sample_patient_id):
    start = future_datetime.replace(hour=10, minute=0, second=0, microsecond=0)
    end = future_datetime.replace(hour=11, minute=0, second=0, microsecond=0)
    return {
        "id": "event_abc123",
        "summary": "Consultation",
        "description": "Regular checkup",
        "start": {"dateTime": start.isoformat()},
        "end": {"dateTime": end.isoformat()},
        "transparency": "opaque",
        "extendedProperties": {"private": {"patient_id": sample_patient_id}},
    }
