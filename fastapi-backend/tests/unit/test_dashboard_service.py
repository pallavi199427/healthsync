from __future__ import annotations

from datetime import date, datetime

import pytest

from src.exceptions import NotFoundError
from src.schemas.dashboard import NoteUpdate, ProtocolSave
from src.services.dashboard_service import DashboardService


class FakeDashboardRepository:
    def __init__(self):
        self.protocol_payload = None
        self.note_update_payload = None

    async def get_report(self, user_id: int, report_id: int | None = None):
        return {"report_json": '{"summary":"stable"}'}

    async def get_report_comparison(self, user_id: int):
        return {"report_comparison": '{"trend":"improved"}'}

    async def get_protocol(self, user_id: int):
        return {"user_protocol": '{"phase":"active"}'}

    async def save_protocol(self, user_id: int, protocol_json: str, updated_by: str, audit_reason: str | None = None):
        self.protocol_payload = (user_id, protocol_json, updated_by, audit_reason)
        return {"id": 10, "user_id": user_id, "status": "draft"}

    async def update_note(self, note_id: int, fields: dict, updated_by: str):
        self.note_update_payload = (note_id, fields, updated_by)
        return {"id": note_id, **fields, "updated_by": updated_by}


def test_parse_json_field_handles_json_and_invalid_strings():
    assert DashboardService._parse_json_field('{"a": 1}') == {"a": 1}
    assert DashboardService._parse_json_field("[1, 2]") == [1, 2]
    assert DashboardService._parse_json_field("plain text") == "plain text"
    assert DashboardService._parse_json_field({"already": "parsed"}) == {"already": "parsed"}


def test_calculate_age_handles_dates_and_datetimes():
    assert DashboardService._calculate_age(date.today()) == 0
    assert DashboardService._calculate_age(datetime.combine(date.today(), datetime.min.time())) == 0
    assert DashboardService._calculate_age(None) is None


def test_format_journey_selects_first_non_completed_milestone():
    completed_at = datetime(2026, 5, 9, 8, 30)
    journey = DashboardService._format_journey(
        [
            {
                "milestone_key": "profile",
                "title": "Profile",
                "kind": "form",
                "status": "COMPLETED",
                "sort_order": 1,
                "completed_at": completed_at,
            },
            {
                "milestone_key": "labs",
                "title": "Labs",
                "kind": "upload",
                "phase": "clinical",
                "status": "ACTION_REQUIRED",
                "sort_order": 2,
                "meta": {"required": True},
            },
        ]
    )

    assert journey["currentMilestoneKey"] == "labs"
    assert journey["milestones"][0]["completedAt"] == "2026-05-09T08:30:00"
    assert journey["milestones"][1]["phase"] == "clinical"


@pytest.mark.asyncio
async def test_save_protocol_serializes_payload_before_repository_call():
    repo = FakeDashboardRepository()
    service = DashboardService(repo, conn=None)

    response = await service.save_protocol(
        132,
        ProtocolSave(protocol={"target": "stable"}, auditReason="clinical review"),
        "staff:1:dha_admin",
    )

    assert response["success"] is True
    assert repo.protocol_payload == (132, '{"target": "stable"}', "staff:1:dha_admin", "clinical review")


@pytest.mark.asyncio
async def test_dashboard_payload_getters_parse_present_json():
    repo = FakeDashboardRepository()
    service = DashboardService(repo, conn=None)

    assert await service.get_report(132) == {"summary": "stable"}
    assert await service.get_report_comparison(132) == {"trend": "improved"}
    assert await service.get_protocol(132) == {"phase": "active"}


@pytest.mark.asyncio
async def test_get_report_raises_not_found_when_missing():
    class MissingReportRepository(FakeDashboardRepository):
        async def get_report(self, user_id: int, report_id: int | None = None):
            return None

    service = DashboardService(MissingReportRepository(), conn=None)

    with pytest.raises(NotFoundError, match="Health report not found") as exc:
        await service.get_report(132, report_id=44)

    assert exc.value.details == {"user_id": 132, "report_id": 44}


@pytest.mark.asyncio
async def test_get_report_comparison_raises_not_found_when_missing():
    class MissingComparisonRepository(FakeDashboardRepository):
        async def get_report_comparison(self, user_id: int):
            return {"report_comparison": None}

    service = DashboardService(MissingComparisonRepository(), conn=None)

    with pytest.raises(NotFoundError, match="Report comparison not found") as exc:
        await service.get_report_comparison(132)

    assert exc.value.details == {"user_id": 132}


@pytest.mark.asyncio
async def test_get_protocol_raises_not_found_when_missing():
    class MissingProtocolRepository(FakeDashboardRepository):
        async def get_protocol(self, user_id: int):
            return {"user_protocol": None}

    service = DashboardService(MissingProtocolRepository(), conn=None)

    with pytest.raises(NotFoundError, match="Protocol not found") as exc:
        await service.get_protocol(132)

    assert exc.value.details == {"user_id": 132}


@pytest.mark.asyncio
async def test_update_note_maps_api_fields_to_database_fields():
    repo = FakeDashboardRepository()
    service = DashboardService(repo, conn=None)

    response = await service.update_note(
        7,
        NoteUpdate(noteType="clinical", title="Follow up", priority="high", updatedBy="doctor-1"),
        "staff:1:dha_admin",
    )

    assert response["success"] is True
    assert repo.note_update_payload == (
        7,
        {"note_type": "clinical", "title": "Follow up", "priority": "high"},
        "staff:1:dha_admin",
    )


@pytest.mark.asyncio
async def test_update_note_raises_when_repository_returns_no_row():
    class MissingNoteRepository(FakeDashboardRepository):
        async def update_note(self, note_id: int, fields: dict, updated_by: str):
            return None

    service = DashboardService(MissingNoteRepository(), conn=None)

    with pytest.raises(NotFoundError, match="Note not found"):
        await service.update_note(999, NoteUpdate(updatedBy="doctor-1"), "staff:1:dha_admin")
