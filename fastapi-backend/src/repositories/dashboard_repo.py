from __future__ import annotations

from typing import Any, Dict, Optional

from .base import BaseRepository


class DashboardRepository(BaseRepository):

    _ASSIGNMENT_COLUMNS = {"assigned_doctor_id", "assigned_dha_id"}

    async def get_patients_list(self, assigned_to: tuple[str, str] | None = None):
        """
        assigned_to: optional (column, staff_id) filter, e.g. ("assigned_doctor_id", "42"),
        restricting the list to patients assigned to that staff member. None returns everyone.
        """
        where_clause = ""
        params: Dict[str, Any] = {}
        if assigned_to is not None:
            column, staff_id = assigned_to
            if column not in self._ASSIGNMENT_COLUMNS:
                raise ValueError(f"Invalid assignment column: {column}")
            where_clause = f"WHERE u.{column} = %(staff_id)s"
            params["staff_id"] = staff_id

        cur = await self.conn.execute(f"""
            SELECT u.id, u.planexpiry, p.display_name, p.dob,
                   p.height_cm, p.weight_kg, p.sex, p.email, p.phone,
                   u.assigned_doctor_id, doc.full_name AS doctor_name,
                   u.assigned_dha_id, dha.full_name AS dha_name
            FROM users u
            LEFT JOIN user_profiles p ON u.id = p.user_id
            LEFT JOIN staff doc ON doc.id = u.assigned_doctor_id
            LEFT JOIN staff dha ON dha.id = u.assigned_dha_id
            {where_clause}
            ORDER BY u.planexpiry DESC NULLS LAST
        """, params)
        return await cur.fetchall()

    async def get_assignment(self, user_id: int) -> dict | None:
        cur = await self.conn.execute(
            "SELECT assigned_doctor_id, assigned_dha_id FROM users WHERE id = %(user_id)s",
            {"user_id": user_id},
        )
        return await cur.fetchone()

    async def assign_doctor(self, user_id: int, doctor_id: int | None) -> dict | None:
        cur = await self.conn.execute(
            "UPDATE users SET assigned_doctor_id = %(doctor_id)s WHERE id = %(user_id)s "
            "RETURNING id, assigned_doctor_id",
            {"user_id": user_id, "doctor_id": doctor_id},
        )
        return await cur.fetchone()

    async def assign_dha(self, user_id: int, dha_id: int | None) -> dict | None:
        cur = await self.conn.execute(
            "UPDATE users SET assigned_dha_id = %(dha_id)s WHERE id = %(user_id)s "
            "RETURNING id, assigned_dha_id",
            {"user_id": user_id, "dha_id": dha_id},
        )
        return await cur.fetchone()

    async def get_patient_info(self, user_id: int):
        cur = await self.conn.execute("""
            SELECT u.id, u.external_id, u.created_at, u.planexpiry,
                   p.display_name, p.email, p.phone, p.dob, p.sex,
                   p.height_cm, p.weight_kg, p.avatar_url, p.tz, p.locale
            FROM users u
            LEFT JOIN user_profiles p ON u.id = p.user_id
            WHERE u.id = %(user_id)s
        """, {"user_id": user_id})
        return await cur.fetchone()

    async def get_report(self, user_id: int, report_id: int = None):
        if report_id is not None:
            cur = await self.conn.execute(
                """SELECT report_json FROM user_reports
                   WHERE user_id = %(uid)s AND id = %(rid)s
                     AND report_json IS NOT NULL
                     AND report_json::text NOT IN ('{}', 'null', '')
                   LIMIT 1""",
                {"uid": user_id, "rid": report_id},
            )
        else:
            cur = await self.conn.execute(
                """SELECT report_json FROM user_reports
                   WHERE user_id = %(uid)s
                     AND report_json IS NOT NULL
                     AND report_json::text NOT IN ('{}', 'null', '')
                   ORDER BY generated_at DESC LIMIT 1""",
                {"uid": user_id},
            )
        return await cur.fetchone()

    async def get_report_comparison(self, user_id: int):
        cur = await self.conn.execute(
            "SELECT report_comparison FROM user_reports WHERE user_id = %(uid)s ORDER BY generated_at DESC LIMIT 1",
            {"uid": user_id},
        )
        return await cur.fetchone()

    async def get_report_list(self, user_id: int):
        cur = await self.conn.execute(
            """SELECT id, report_date, generated_at FROM user_reports
               WHERE user_id = %(uid)s
                 AND report_json IS NOT NULL
                 AND report_json::text NOT IN ('{}', 'null', '')
               ORDER BY report_date DESC NULLS LAST, generated_at DESC""",
            {"uid": user_id},
        )
        return await cur.fetchall()

    async def get_protocol(self, user_id: int):
        cur = await self.conn.execute("""
            SELECT user_protocol, status, created_at, approved_by, approved_at, updated_at
            FROM user_protocols
            WHERE user_id = %(uid)s
            ORDER BY updated_at DESC LIMIT 1
        """, {"uid": user_id})
        return await cur.fetchone()

    async def save_protocol(
        self,
        user_id: int,
        protocol_json: str,
        updated_by: str,
        audit_reason: Optional[str] = None,
    ):
        cur = await self.conn.execute(
            "SELECT id FROM user_protocols WHERE user_id = %(uid)s ORDER BY updated_at DESC LIMIT 1",
            {"uid": user_id},
        )
        existing = await cur.fetchone()

        if existing:
            cur = await self.conn.execute("""
                UPDATE user_protocols
                SET user_protocol = %(proto)s,
                    status = 'draft',
                    updated_by = %(updated_by)s,
                    audit_reason = %(audit_reason)s,
                    updated_at = NOW()
                WHERE id = %(id)s
                RETURNING id, user_id, status, created_at, updated_at, created_by, updated_by, audit_reason
            """, {"proto": protocol_json, "id": existing["id"], "updated_by": updated_by, "audit_reason": audit_reason})
        else:
            cur = await self.conn.execute("""
                INSERT INTO user_protocols (user_id, user_protocol, status, created_at, updated_at, created_by, updated_by, audit_reason)
                VALUES (%(uid)s, %(proto)s, 'draft', NOW(), NOW(), %(updated_by)s, %(updated_by)s, %(audit_reason)s)
                RETURNING id, user_id, status, created_at, updated_at, created_by, updated_by, audit_reason
            """, {"uid": user_id, "proto": protocol_json, "updated_by": updated_by, "audit_reason": audit_reason})

        return await cur.fetchone()

    async def save_weekly_targets(
        self,
        user_id: int,
        targets_json: str,
        updated_by: str,
        audit_reason: Optional[str] = None,
    ):
        cur = await self.conn.execute(
            "SELECT id FROM user_protocols WHERE user_id = %(uid)s ORDER BY updated_at DESC LIMIT 1",
            {"uid": user_id},
        )
        existing = await cur.fetchone()

        if existing:
            cur = await self.conn.execute("""
                UPDATE user_protocols
                SET dha_protocol = %(targets)s::jsonb,
                    weekly_targets_updated_by = %(updated_by)s,
                    weekly_targets_audit_reason = %(audit_reason)s,
                    updated_by = %(updated_by)s,
                    updated_at = NOW()
                WHERE id = %(id)s
                RETURNING id, user_id, status, created_at, updated_at, updated_by, weekly_targets_updated_by, weekly_targets_audit_reason
            """, {"targets": targets_json, "id": existing["id"], "updated_by": updated_by, "audit_reason": audit_reason})
        else:
            cur = await self.conn.execute("""
                INSERT INTO user_protocols (user_id, dha_protocol, status, created_at, updated_at, created_by, updated_by, weekly_targets_updated_by, weekly_targets_audit_reason)
                VALUES (%(uid)s, %(targets)s::jsonb, 'draft', NOW(), NOW(), %(updated_by)s, %(updated_by)s, %(updated_by)s, %(audit_reason)s)
                RETURNING id, user_id, status, created_at, updated_at, created_by, updated_by, weekly_targets_updated_by, weekly_targets_audit_reason
            """, {"uid": user_id, "targets": targets_json, "updated_by": updated_by, "audit_reason": audit_reason})

        return await cur.fetchone()

    async def get_notes(self, user_id: int, include_deleted: bool = False):
        if include_deleted:
            cur = await self.conn.execute(
                "SELECT * FROM patient_notes WHERE user_id = %(uid)s ORDER BY created_at DESC",
                {"uid": user_id},
            )
        else:
            cur = await self.conn.execute(
                "SELECT * FROM patient_notes WHERE user_id = %(uid)s AND is_deleted = FALSE ORDER BY created_at DESC",
                {"uid": user_id},
            )
        return await cur.fetchall()

    async def create_note(self, user_id: int, note_type: str, title: Optional[str], content: str,
                          tags: Optional[str], priority: str, created_by: str):
        cur = await self.conn.execute("""
            INSERT INTO patient_notes (user_id, note_type, title, content, tags, priority, created_by)
            VALUES (%(uid)s, %(ntype)s, %(title)s, %(content)s, %(tags)s, %(priority)s, %(created_by)s)
            RETURNING *
        """, {
            "uid": user_id, "ntype": note_type, "title": title,
            "content": content, "tags": tags, "priority": priority, "created_by": created_by,
        })
        return await cur.fetchone()

    async def update_note(self, note_id: int, fields: Dict[str, Any], updated_by: str):
        allowed_fields = {"note_type", "title", "content", "tags", "priority"}
        params = {key: value for key, value in fields.items() if key in allowed_fields}
        sets = [f"{key} = %({key})s" for key in params]
        sets.append("updated_by = %(updated_by)s")
        sets.append("updated_at = CURRENT_TIMESTAMP")
        params["updated_by"] = updated_by
        params["note_id"] = note_id
        query = f"""
            UPDATE patient_notes
            SET {', '.join(sets)}
            WHERE id = %(note_id)s AND is_deleted = FALSE
            RETURNING *
        """
        cur = await self.conn.execute(query, params)
        return await cur.fetchone()

    async def delete_note(self, note_id: int, deleted_by: str):
        cur = await self.conn.execute("""
            UPDATE patient_notes
            SET is_deleted = TRUE, deleted_by = %(deleted_by)s, deleted_at = CURRENT_TIMESTAMP
            WHERE id = %(note_id)s AND is_deleted = FALSE
            RETURNING id, user_id, created_at
        """, {"deleted_by": deleted_by, "note_id": note_id})
        return await cur.fetchone()

    async def get_note_stats(self, user_id: int):
        cur = await self.conn.execute("""
            SELECT
                COUNT(*) as total_notes,
                COUNT(*) FILTER (WHERE is_deleted = FALSE) as active_notes,
                COUNT(*) FILTER (WHERE is_deleted = TRUE) as deleted_notes,
                COUNT(*) FILTER (WHERE priority = 'urgent') as urgent_notes,
                COUNT(*) FILTER (WHERE priority = 'high') as high_priority_notes,
                COUNT(DISTINCT note_type) as note_types_count,
                MAX(created_at) as latest_note_date
            FROM patient_notes
            WHERE user_id = %(uid)s
        """, {"uid": user_id})
        return await cur.fetchone()

    async def get_daily_check(self, user_id: int):
        cur = await self.conn.execute(
            "SELECT checked FROM daily_checks WHERE user_id = %(uid)s AND check_date = CURRENT_DATE",
            {"uid": user_id},
        )
        return await cur.fetchone()

    async def upsert_daily_check(self, user_id: int):
        await self.conn.execute("""
            INSERT INTO daily_checks (user_id, check_date, checked)
            VALUES (%(uid)s, CURRENT_DATE, true)
            ON CONFLICT (user_id, check_date)
            DO UPDATE SET checked = true
        """, {"uid": user_id})
