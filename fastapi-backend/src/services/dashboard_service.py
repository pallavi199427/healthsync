from __future__ import annotations

import json
import logging
from datetime import date, datetime
from typing import Any, Optional

from psycopg import AsyncConnection

from ..exceptions import NotFoundError
from ..repositories import DashboardRepository, JourneyRepository
from ..schemas.dashboard import NoteCreate, NoteDelete, NoteUpdate, ProtocolSave, WeeklyTargetsSave

logger = logging.getLogger(__name__)


class DashboardService:
    def __init__(self, repo: DashboardRepository, conn: AsyncConnection):
        self.repo = repo
        self.conn = conn

    async def list_patients(self, assigned_to: tuple[str, str] | None = None) -> list[dict[str, Any]]:
        rows = await self.repo.get_patients_list(assigned_to)
        return [self._format_patient_list_item(row) for row in rows]

    async def assign_doctor(self, user_id: int, doctor_id: int | None) -> dict[str, Any]:
        result = await self.repo.assign_doctor(user_id, doctor_id)
        if not result:
            raise NotFoundError(f"Patient '{user_id}' not found")
        return {"id": result["id"], "assignedDoctorId": result["assigned_doctor_id"]}

    async def assign_dha(self, user_id: int, dha_id: int | None) -> dict[str, Any]:
        result = await self.repo.assign_dha(user_id, dha_id)
        if not result:
            raise NotFoundError(f"Patient '{user_id}' not found")
        return {"id": result["id"], "assignedDhaId": result["assigned_dha_id"]}

    async def get_patient_info(self, user_id: int) -> dict[str, Any]:
        row = await self.repo.get_patient_info(user_id)
        if not row:
            raise NotFoundError("Patient not found")

        milestones = await JourneyRepository.get_user_journey(self.conn, user_id)
        return self._format_patient_info(row, milestones)

    async def get_report_list(self, user_id: int) -> list[dict[str, Any]]:
        rows = await self.repo.get_report_list(user_id)
        return [
            {
                "id": row["id"],
                "report_date": self._isoformat(row.get("report_date")),
                "generated_at": self._isoformat(row.get("generated_at")),
            }
            for row in rows
        ]

    async def get_report(self, user_id: int, report_id: Optional[int] = None) -> Any:
        row = await self.repo.get_report(user_id, report_id=report_id)
        if row and row["report_json"]:
            return self._parse_json_field(row["report_json"])

        raise NotFoundError(
            "Health report not found",
            details={"user_id": user_id, "report_id": report_id},
        )

    async def get_report_comparison(self, user_id: int) -> Any:
        row = await self.repo.get_report_comparison(user_id)
        if row and row["report_comparison"]:
            return self._parse_json_field(row["report_comparison"])

        raise NotFoundError(
            "Report comparison not found",
            details={"user_id": user_id},
        )

    async def get_protocol(self, user_id: int) -> Any:
        row = await self.repo.get_protocol(user_id)
        if row and row["user_protocol"]:
            protocol_data = self._parse_json_field(row["user_protocol"])
            if isinstance(protocol_data, dict):
                return protocol_data
            return {"protocol": protocol_data}

        raise NotFoundError(
            "Protocol not found",
            details={"user_id": user_id},
        )

    async def save_protocol(self, user_id: int, body: ProtocolSave, actor: str) -> dict[str, Any]:
        result = await self.repo.save_protocol(
            user_id,
            json.dumps(body.protocol),
            updated_by=actor,
            audit_reason=body.auditReason,
        )
        logger.info("Protocol saved for patient %s by=%s reason=%s", user_id, actor, body.auditReason)
        return {"success": True, "message": "Protocol saved successfully", "data": result}

    async def save_weekly_targets(self, user_id: int, body: WeeklyTargetsSave, actor: str) -> dict[str, Any]:
        result = await self.repo.save_weekly_targets(
            user_id,
            json.dumps(body.weekly_targets),
            updated_by=actor,
            audit_reason=body.auditReason,
        )
        logger.info("Weekly targets saved for patient %s by=%s reason=%s", user_id, actor, body.auditReason)
        return {"success": True, "message": "Weekly targets saved successfully", "data": result}

    async def get_notes(self, user_id: int, include_deleted: bool = False) -> dict[str, Any]:
        try:
            rows = await self.repo.get_notes(user_id, include_deleted=include_deleted)
            return {"user_id": user_id, "count": len(rows), "notes": rows}
        except Exception:
            logger.exception("Failed to fetch notes for patient %s", user_id)
            return {"user_id": user_id, "count": 0, "notes": []}

    async def create_note(self, body: NoteCreate, actor: str) -> dict[str, Any]:
        row = await self.repo.create_note(
            user_id=body.user_id,
            note_type=body.noteType,
            title=body.title,
            content=body.content,
            tags=body.tags,
            priority=body.priority,
            created_by=actor,
        )
        return {"success": True, "note": row}

    async def update_note(self, note_id: int, body: NoteUpdate, actor: str) -> dict[str, Any]:
        fields: dict[str, Any] = {}
        if body.noteType is not None:
            fields["note_type"] = body.noteType
        if body.title is not None:
            fields["title"] = body.title
        if body.content is not None:
            fields["content"] = body.content
        if body.tags is not None:
            fields["tags"] = body.tags
        if body.priority is not None:
            fields["priority"] = body.priority

        row = await self.repo.update_note(note_id, fields=fields, updated_by=actor)
        if not row:
            raise NotFoundError("Note not found or already deleted")
        return {"success": True, "note": row}

    async def delete_note(self, note_id: int, body: NoteDelete, actor: str) -> dict[str, Any]:
        row = await self.repo.delete_note(note_id, deleted_by=actor)
        if not row:
            raise NotFoundError("Note not found or already deleted")
        return {"success": True, "message": "Note deleted successfully", "deletedNote": row}

    async def get_note_stats(self, user_id: int) -> dict[str, Any]:
        try:
            row = await self.repo.get_note_stats(user_id)
            return {"user_id": user_id, "stats": row}
        except Exception:
            logger.exception("Failed to fetch note stats for patient %s", user_id)
            return {"user_id": user_id, "stats": {"total_notes": 0, "active_notes": 0}}

    async def get_daily_check(self, user_id: int) -> dict[str, bool]:
        row = await self.repo.get_daily_check(user_id)
        return {"checked": row["checked"] if row else False}

    async def mark_daily_check(self, user_id: int) -> dict[str, bool]:
        await self.repo.upsert_daily_check(user_id)
        return {"success": True, "checked": True}

    @classmethod
    def _format_patient_list_item(cls, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": row["id"],
            "name": row["display_name"] or f'User {row["id"]}',
            "age": cls._calculate_age(row.get("dob")),
            "dateOfBirth": cls._isoformat(row.get("dob")),
            "planExpiry": cls._isoformat(row.get("planexpiry")),
            "heightCm": row["height_cm"],
            "weightKg": row["weight_kg"],
            "sex": row["sex"],
            "email": row["email"],
            "phone": row["phone"],
            "assignedDoctorId": row.get("assigned_doctor_id"),
            "assignedDoctorName": row.get("doctor_name"),
            "assignedDhaId": row.get("assigned_dha_id"),
            "assignedDhaName": row.get("dha_name"),
        }

    @classmethod
    def _format_patient_info(cls, row: dict[str, Any], milestones: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "external_id": row["external_id"],
            "name": row["display_name"] or f'User {row["id"]}',
            "age": cls._calculate_age(row.get("dob")),
            "dateOfBirth": cls._isoformat(row.get("dob")),
            "email": row["email"],
            "phone": row["phone"],
            "sex": row["sex"],
            "heightCm": row["height_cm"],
            "weightKg": row["weight_kg"],
            "avatarUrl": row["avatar_url"],
            "timezone": row["tz"],
            "locale": row["locale"],
            "planExpiryDate": cls._isoformat(row.get("planexpiry")),
            "createdAt": cls._isoformat(row.get("created_at")),
            "journey": cls._format_journey(milestones),
        }

    @classmethod
    def _format_journey(cls, milestones: list[dict[str, Any]]) -> dict[str, Any]:
        current = next(
            (milestone for milestone in milestones if milestone["status"] != "COMPLETED"),
            milestones[-1] if milestones else None,
        )
        return {
            "currentMilestoneKey": current["milestone_key"] if current else None,
            "milestones": [
                {
                    "milestoneKey": milestone["milestone_key"],
                    "title": milestone["title"],
                    "kind": milestone["kind"],
                    "phase": milestone.get("phase", "onboarding"),
                    "status": milestone["status"],
                    "sortOrder": milestone["sort_order"],
                    "meta": milestone.get("meta") or {},
                    "completedAt": cls._isoformat(milestone.get("completed_at")),
                }
                for milestone in milestones
            ],
        }

    @staticmethod
    def _calculate_age(dob: date | datetime | None) -> int | None:
        if dob is None:
            return None
        today = date.today()
        if isinstance(dob, datetime):
            dob = dob.date()
        age = today.year - dob.year
        if (today.month, today.day) < (dob.month, dob.day):
            age -= 1
        return age

    @staticmethod
    def _parse_json_field(value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, dict) or isinstance(value, list):
            return value
        if isinstance(value, str):
            try:
                return json.loads(value)
            except (json.JSONDecodeError, ValueError):
                return value
        return value

    @staticmethod
    def _isoformat(value: Any) -> str | None:
        return value.isoformat() if value else None
