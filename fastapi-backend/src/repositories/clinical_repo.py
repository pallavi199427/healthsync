from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import psycopg.rows

from .base import BaseRepository


class ClinicalRepository(BaseRepository):
    async def get_latest_report_json(self, user_id: int) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT report_json
                FROM user_reports
                WHERE user_id = %s
                  AND report_json IS NOT NULL
                  AND report_json::text NOT IN ('{}', 'null', '')
                ORDER BY report_date DESC NULLS LAST, generated_at DESC
                LIMIT 1
                """,
                (user_id,),
            )
            row = await cur.fetchone()
        if not row:
            return None
        payload = row["report_json"]
        if isinstance(payload, str):
            return json.loads(payload)
        return payload

    async def get_questionnaire_answers(self, user_id: int) -> List[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT
                    qr.question_id,
                    qr.answer_id,
                    qr.answer,
                    qr.dha_id,
                    qr.synced_at,
                    qq.description,
                    qq.optional_type,
                    qq.optionals,
                    qt.topic_name
                FROM questionnaire_responses qr
                LEFT JOIN questionnaire_questions qq ON qq.question_id = qr.question_id
                LEFT JOIN questionnaire_topics qt ON qt.topic_id = qq.topic_id
                WHERE qr.user_id = %s
                ORDER BY COALESCE(qt.topic_order, 999),
                         COALESCE(qq.question_order, 999),
                         qr.question_id
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def get_recent_glucose_readings(self, user_id: int, days: int = 7) -> List[Dict[str, Any]]:
        start = datetime.now(timezone.utc) - timedelta(days=days)
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT ts, mgdl, sensor_serial, source, device_id
                FROM cgm_points
                WHERE user_id = %s AND ts >= %s
                ORDER BY ts DESC
                LIMIT 3000
                """,
                (str(user_id), start),
            )
            return await cur.fetchall()

    async def get_latest_cgm_timestamp(self, user_id: int) -> Optional[datetime]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT MAX(ts) AS latest_ts FROM cgm_points WHERE user_id = %s",
                (str(user_id),),
            )
            row = await cur.fetchone()
        return row["latest_ts"] if row else None

    async def get_user_profile(self, user_id: int) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT u.id, u.external_id, p.display_name, p.email, p.phone,
                       p.dob, p.sex, p.height_cm, p.weight_kg
                FROM users u
                LEFT JOIN user_profiles p ON p.user_id = u.id
                WHERE u.id = %s
                """,
                (user_id,),
            )
            return await cur.fetchone()

    async def upsert_problem(self, data: Dict[str, Any]) -> tuple[Dict[str, Any], bool]:
        existing = await self._find_active_problem(data["user_id"], data["problem_key"], data["source"])
        if existing:
            async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
                await cur.execute(
                    """
                    UPDATE patient_clinical_problems
                    SET problem_name = %s,
                        severity = %s,
                        evidence_json = %s::jsonb,
                        updated_at = NOW()
                    WHERE id = %s
                    RETURNING *
                    """,
                    (
                        data["problem_name"],
                        data["severity"],
                        json.dumps(data["evidence_json"]),
                        existing["id"],
                    ),
                )
                return await cur.fetchone(), False

        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                INSERT INTO patient_clinical_problems
                    (user_id, problem_key, problem_name, status, severity, source, evidence_json)
                VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb)
                RETURNING *
                """,
                (
                    data["user_id"],
                    data["problem_key"],
                    data["problem_name"],
                    data.get("status", "suspected"),
                    data["severity"],
                    data["source"],
                    json.dumps(data["evidence_json"]),
                ),
            )
            return await cur.fetchone(), True

    async def upsert_alert(self, data: Dict[str, Any]) -> tuple[Dict[str, Any], bool]:
        existing = await self._find_active_alert(data["user_id"], data["alert_type"], data["evidence_fingerprint"])
        if existing:
            async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
                await cur.execute(
                    """
                    UPDATE clinical_alerts
                    SET severity = %s,
                        title = %s,
                        message = %s,
                        evidence_json = %s::jsonb,
                        updated_at = NOW()
                    WHERE id = %s
                    RETURNING *
                    """,
                    (
                        data["severity"],
                        data["title"],
                        data["message"],
                        json.dumps(data["evidence_json"]),
                        existing["id"],
                    ),
                )
                return await cur.fetchone(), False

        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                INSERT INTO clinical_alerts
                    (user_id, alert_type, severity, title, message, evidence_json, evidence_fingerprint)
                VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
                RETURNING *
                """,
                (
                    data["user_id"],
                    data["alert_type"],
                    data["severity"],
                    data["title"],
                    data["message"],
                    json.dumps(data["evidence_json"]),
                    data["evidence_fingerprint"],
                ),
            )
            return await cur.fetchone(), True

    async def list_problems(self, user_id: int) -> List[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT *
                FROM patient_clinical_problems
                WHERE user_id = %s
                  AND status IN ('suspected', 'active')
                  AND review_status IN ('pending', 'accepted')
                ORDER BY
                  CASE severity
                    WHEN 'critical' THEN 0 WHEN 'urgent' THEN 1
                    WHEN 'warning' THEN 2 ELSE 3
                  END,
                  updated_at DESC
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def list_alerts(self, user_id: int) -> List[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT *
                FROM clinical_alerts
                WHERE user_id = %s AND status IN ('active', 'acknowledged')
                ORDER BY
                  CASE severity
                    WHEN 'emergency' THEN 0 WHEN 'urgent' THEN 1
                    WHEN 'warning' THEN 2 ELSE 3
                  END,
                  triggered_at DESC
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def review_problem(self, problem_id: int, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        allowed_fields = {"status", "review_status", "reviewed_by", "reviewed_at", "review_reason"}
        assignments = []
        params: list[Any] = []
        for key, value in fields.items():
            if key not in allowed_fields:
                continue
            assignments.append(f"{key} = %s")
            params.append(value)
        assignments.append("updated_at = NOW()")
        params.append(problem_id)

        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                UPDATE patient_clinical_problems
                SET {', '.join(assignments)}
                WHERE id = %s
                RETURNING *
                """,
                params,
            )
            return await cur.fetchone()

    async def review_alert(self, alert_id: int, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        allowed_fields = {
            "status", "assigned_to", "acknowledged_at", "resolved_at",
            "reviewed_by", "reviewed_at", "review_reason",
        }
        assignments = []
        params: list[Any] = []
        for key, value in fields.items():
            if key not in allowed_fields:
                continue
            assignments.append(f"{key} = %s")
            params.append(value)
        assignments.append("updated_at = NOW()")
        params.append(alert_id)

        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                UPDATE clinical_alerts
                SET {', '.join(assignments)}
                WHERE id = %s
                RETURNING *
                """,
                params,
            )
            return await cur.fetchone()

    async def _find_active_problem(self, user_id: int, problem_key: str, source: str) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT *
                FROM patient_clinical_problems
                WHERE user_id = %s
                  AND problem_key = %s
                  AND source = %s
                  AND status IN ('suspected', 'active')
                  AND review_status <> 'dismissed'
                LIMIT 1
                """,
                (user_id, problem_key, source),
            )
            return await cur.fetchone()

    async def _find_active_alert(self, user_id: int, alert_type: str, fingerprint: str) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT *
                FROM clinical_alerts
                WHERE user_id = %s
                  AND alert_type = %s
                  AND evidence_fingerprint = %s
                  AND status IN ('active', 'acknowledged')
                LIMIT 1
                """,
                (user_id, alert_type, fingerprint),
            )
            return await cur.fetchone()
