"""
Repository for questionnaire and medication data operations.
Handles database operations for syncing and retrieving patient data.
"""
from __future__ import annotations

from datetime import datetime
from typing import Dict, List, Any, Optional

from psycopg import sql

from .base import BaseRepository


def _values_clause(n_cols: int, n_rows: int) -> str:
    row = "(" + ",".join(["%s"] * n_cols) + ")"
    return ",".join([row] * n_rows)


def _flatten(rows: List[tuple]) -> tuple:
    return tuple(v for row in rows for v in row)


class QuestionnaireRepository(BaseRepository):
    """Repository for questionnaire and medication data operations."""

    async def sync_questionnaire_data(
        self,
        user_id: int,
        questionnaire_data: Dict[str, List[Dict[str, Any]]]
    ) -> int:
        """
        Sync questionnaire data from API to database.

        Args:
            user_id: The user ID
            questionnaire_data: Dict with topics as keys and questions as values

        Returns:
            Number of records synced
        """
        # Flatten to a single question list, then batch each destination table
        # into one multi-row upsert instead of 3 round trips per question.
        all_questions = [q for questions in questionnaire_data.values() for q in questions]
        if not all_questions:
            return 0

        # ON CONFLICT can't target the same key twice within one INSERT, so
        # dedupe by key, keeping the last occurrence (matches sequential
        # execute-per-row behavior, where the last write for a key wins).
        topics_by_id: Dict[Any, tuple] = {}
        questions_by_id: Dict[Any, tuple] = {}
        responses_by_qid: Dict[Any, tuple] = {}
        for question in all_questions:
            topics_by_id[question["topicId"]] = (
                question["topicId"], question["topicName"], question.get("topicOrder")
            )
            questions_by_id[question["questionId"]] = (
                question["questionId"],
                question["topicId"],
                question["description"],
                question.get("optionalType"),
                question.get("optionals"),
                question.get("questionOrder"),
            )
            responses_by_qid[question["questionId"]] = (
                user_id,
                question["questionId"],
                question.get("answerId") if question.get("answerId", 0) > 0 else None,
                question.get("answer"),
                question.get("dhaId") if question.get("dhaId", 0) > 0 else None,
            )

        topic_rows = list(topics_by_id.values())
        question_rows = list(questions_by_id.values())
        response_rows = list(responses_by_qid.values())

        async with self.conn.transaction():
            async with self.conn.cursor() as cur:
                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO questionnaire_topics (topic_id, topic_name, topic_order)
                        VALUES {values}
                        ON CONFLICT (topic_id) DO UPDATE
                        SET topic_name = EXCLUDED.topic_name,
                            topic_order = EXCLUDED.topic_order,
                            updated_at = NOW()
                        """
                    ).format(values=sql.SQL(_values_clause(3, len(topic_rows)))),
                    _flatten(topic_rows),
                )

                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO questionnaire_questions
                            (question_id, topic_id, description, optional_type, optionals, question_order)
                        VALUES {values}
                        ON CONFLICT (question_id) DO UPDATE
                        SET description = EXCLUDED.description,
                            optional_type = EXCLUDED.optional_type,
                            optionals = EXCLUDED.optionals,
                            question_order = EXCLUDED.question_order,
                            updated_at = NOW()
                        """
                    ).format(values=sql.SQL(_values_clause(6, len(question_rows)))),
                    _flatten(question_rows),
                )

                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO questionnaire_responses
                            (user_id, question_id, answer_id, answer, dha_id, synced_at)
                        VALUES {values}
                        ON CONFLICT (user_id, question_id) DO UPDATE
                        SET answer_id = EXCLUDED.answer_id,
                            answer = EXCLUDED.answer,
                            dha_id = EXCLUDED.dha_id,
                            updated_at = NOW(),
                            synced_at = NOW()
                        """
                    ).format(
                        values=sql.SQL(",").join(
                            sql.SQL("(%s, %s, %s, %s, %s, NOW())") for _ in response_rows
                        )
                    ),
                    _flatten(response_rows),
                )

        return len(all_questions)

    async def sync_medications(
        self,
        user_id: int,
        medications: List[Dict[str, Any]]
    ) -> int:
        """
        Sync medication data from API to database.

        Args:
            user_id: The user ID
            medications: List of medication dicts from API

        Returns:
            Number of records synced
        """
        records_synced = 0

        async with self.conn.transaction():
            async with self.conn.cursor() as cur:
                for med in medications:
                    await cur.execute(
                        """
                        INSERT INTO medications
                            (user_id, medication_id, medication_name, dosage, frequency,
                             medication_type, start_date, end_date, note, created_by,
                             creator_id, role_id, progress, status, api_created_at, synced_at, is_user_created)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), FALSE)
                        ON CONFLICT (user_id, medication_id) DO UPDATE
                        SET medication_name = EXCLUDED.medication_name,
                            dosage = EXCLUDED.dosage,
                            frequency = EXCLUDED.frequency,
                            medication_type = EXCLUDED.medication_type,
                            start_date = EXCLUDED.start_date,
                            end_date = EXCLUDED.end_date,
                            note = EXCLUDED.note,
                            created_by = EXCLUDED.created_by,
                            creator_id = EXCLUDED.creator_id,
                            role_id = EXCLUDED.role_id,
                            progress = EXCLUDED.progress,
                            status = EXCLUDED.status,
                            api_created_at = EXCLUDED.api_created_at,
                            is_user_created = FALSE,
                            updated_at = NOW(),
                            synced_at = NOW()
                        """,
                        (
                            user_id,
                            med.get("id"),
                            med.get("medicationName"),
                            med.get("dosage"),
                            med.get("frequency"),
                            med.get("medicationType"),
                            med.get("startDate"),
                            med.get("endDate"),
                            med.get("note"),
                            med.get("createdBy"),
                            med.get("creatorId"),
                            med.get("roleId"),
                            med.get("progress"),
                            med.get("status", 1),
                            med.get("created")  # api_created_at
                        )
                    )
                    records_synced += 1

        return records_synced

    async def log_sync(
        self,
        user_id: int,
        sync_type: str,
        sync_status: str,
        records_synced: int,
        error_message: Optional[str] = None,
        sync_started_at: Optional[datetime] = None
    ) -> int:
        """
        Log a sync operation to api_sync_log table.

        Args:
            user_id: The user ID
            sync_type: Type of sync (questionnaire, medications, all)
            sync_status: Status (success, failed, partial)
            records_synced: Number of records synced
            error_message: Error message if failed
            sync_started_at: When sync started

        Returns:
            The ID of the log entry
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO api_sync_log
                    (user_id, sync_type, sync_status, records_synced, error_message,
                     sync_started_at, sync_completed_at)
                VALUES (%s, %s, %s, %s, %s, %s, NOW())
                RETURNING id
                """,
                (
                    user_id,
                    sync_type,
                    sync_status,
                    records_synced,
                    error_message,
                    sync_started_at or datetime.utcnow()
                )
            )
            row = await cur.fetchone()
            return row["id"] if row else None

    async def get_questionnaire_responses(
        self,
        user_id: int
    ) -> List[Dict[str, Any]]:
        """
        Get all questionnaire responses for a user with question details.

        Args:
            user_id: The user ID

        Returns:
            List of questionnaire response dicts
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    qr.id,
                    qr.user_id,
                    qt.topic_id,
                    qt.topic_name,
                    qt.topic_order,
                    qq.question_id,
                    qq.description as question,
                    qq.optional_type,
                    qq.optionals,
                    qq.question_order,
                    qr.answer_id,
                    qr.answer,
                    qr.dha_id,
                    qr.synced_at
                FROM questionnaire_responses qr
                JOIN questionnaire_questions qq ON qr.question_id = qq.question_id
                JOIN questionnaire_topics qt ON qq.topic_id = qt.topic_id
                WHERE qr.user_id = %s
                ORDER BY qt.topic_order, qq.question_order
                """,
                (user_id,)
            )
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def create_session(
        self,
        user_id: int,
        status: str = "DRAFT"
    ) -> Dict[str, Any]:
        """Create a new questionnaire session."""
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO questionnaire_sessions (user_id, status)
                VALUES (%s, %s)
                RETURNING session_id, user_id, status, started_at, completed_at, updated_at
                """,
                (user_id, status)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def get_session(
        self,
        session_id: str,
        user_id: int
    ) -> Optional[Dict[str, Any]]:
        """Get a specific questionnaire session and its answers."""
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT session_id, user_id, status, started_at, completed_at, updated_at
                FROM questionnaire_sessions
                WHERE session_id = %s AND user_id = %s
                """,
                (session_id, user_id)
            )
            session = await cur.fetchone()
            if not session:
                return None
            
            session_dict = dict(session)
            
            await cur.execute(
                """
                SELECT question_id, answer_id, answer, dha_id
                FROM questionnaire_responses
                WHERE session_id = %s AND user_id = %s
                """,
                (session_id, user_id)
            )
            answers = await cur.fetchall()
            session_dict['answers'] = [dict(a) for a in answers]
            return session_dict

    async def update_session(
        self,
        session_id: str,
        user_id: int,
        status: Optional[str] = None,
        answers: List[Dict[str, Any]] = None
    ) -> Optional[Dict[str, Any]]:
        """Update session status and answers."""
        async with self.conn.transaction():
            async with self.conn.cursor() as cur:
                if status:
                    # Only set completed_at if changing to SUBMITTED
                    completed_at_val = "NOW()" if status == "SUBMITTED" else "completed_at"
                    await cur.execute(
                        f"""
                        UPDATE questionnaire_sessions
                        SET status = %s,
                            updated_at = NOW(),
                            completed_at = CASE WHEN %s = 'SUBMITTED' THEN NOW() ELSE completed_at END
                        WHERE session_id = %s AND user_id = %s
                        """,
                        (status, status, session_id, user_id)
                    )
                    
                if answers is not None:
                    # Update answers associated with this session
                    for ans in answers:
                        await cur.execute(
                            """
                            INSERT INTO questionnaire_responses
                                (user_id, question_id, session_id, answer_id, answer, synced_at)
                            VALUES (%s, %s, %s, %s, %s, NOW())
                            ON CONFLICT (user_id, question_id) DO UPDATE
                            SET answer_id = EXCLUDED.answer_id,
                                answer = EXCLUDED.answer,
                                session_id = EXCLUDED.session_id,
                                updated_at = NOW(),
                                synced_at = NOW()
                            """,
                            (
                                user_id,
                                ans.get("question_id") or ans.get("questionId"),
                                session_id,
                                ans.get("answer_id") or ans.get("answerId"),
                                ans.get("answer")
                            )
                        )
                
        return await self.get_session(session_id, user_id)

    async def get_user_sessions(
        self,
        user_id: int
    ) -> List[Dict[str, Any]]:
        """Get all questionnaire sessions for a user."""
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT session_id, user_id, status, started_at, completed_at, updated_at
                FROM questionnaire_sessions
                WHERE user_id = %s
                ORDER BY updated_at DESC
                """,
                (user_id,)
            )
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def get_medications(
        self,
        user_id: int,
        active_only: bool = False
    ) -> List[Dict[str, Any]]:
        """
        Get medications for a user.

        Args:
            user_id: The user ID
            active_only: If True, only return active medications

        Returns:
            List of medication dicts
        """
        query = """
            SELECT
                id, user_id, medication_id, medication_name, dosage, frequency,
                medication_type, start_date, end_date, note, created_by, creator_id,
                role_id, progress, status, api_created_at, created_at, updated_at, synced_at,
                is_user_created, stopped_reason, stopped_at, stopped_by,
                is_paused, paused_reason, paused_at, paused_by, pause_until
            FROM medications
            WHERE user_id = %s AND COALESCE(is_deleted, FALSE) = FALSE
        """

        if active_only:
            query += " AND status = 1 AND (end_date IS NULL OR end_date >= CURRENT_DATE)"

        query += " ORDER BY start_date DESC"

        async with self.conn.cursor() as cur:
            await cur.execute(query, (user_id,))
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def create_medication(
        self,
        user_id: int,
        medication_name: str,
        medication_type: str,
        dosage: str,
        frequency: str,
        start_date: str,
        end_date: Optional[str],
        note: Optional[str],
        created_by: str,
        audit_reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Create a new user-created medication.

        Args:
            user_id: The user ID
            medication_name: Name of the medication
            medication_type: Type (Medication or Supplement)
            dosage: Dosage information
            frequency: Frequency information
            start_date: Start date
            end_date: End date (optional)
            note: Additional notes (optional)
            created_by: Who created this entry

        Returns:
            The created medication dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO medications
                    (user_id, medication_name, medication_type, dosage, frequency,
                     start_date, end_date, note, created_by, role_id, status,
                     is_user_created, progress, updated_by, audit_reason)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1, 1, TRUE, 'active', %s, %s)
                RETURNING id, user_id, medication_id, medication_name, dosage, frequency,
                          medication_type, start_date, end_date, note, created_by, creator_id,
                          role_id, progress, status, api_created_at, created_at, updated_at,
                          synced_at, is_user_created, stopped_reason, stopped_at, stopped_by,
                          is_paused, paused_reason, paused_at, paused_by, pause_until, audit_reason
                """,
                (
                    user_id,
                    medication_name,
                    medication_type,
                    dosage,
                    frequency,
                    start_date,
                    end_date,
                    note,
                    created_by,
                    created_by,
                    audit_reason
                )
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def update_medication(
        self,
        medication_id: int,
        user_id: int,
        medication_name: Optional[str] = None,
        dosage: Optional[str] = None,
        frequency: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        note: Optional[str] = None,
        medication_type: Optional[str] = None,
        updated_by: Optional[str] = None,
        audit_reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Update an existing medication.

        Args:
            medication_id: The medication record ID
            user_id: The user ID (for verification)
            medication_name: Updated medication name (optional)
            dosage: Updated dosage (optional)
            frequency: Updated frequency (optional)
            start_date: Updated start date (optional)
            end_date: Updated end date (optional)
            note: Updated note (optional)
            medication_type: Updated type (optional)

        Returns:
            The updated medication dict
        """
        # Build dynamic update query
        update_fields = []
        params = []

        if medication_name is not None:
            update_fields.append("medication_name = %s")
            params.append(medication_name)
        if dosage is not None:
            update_fields.append("dosage = %s")
            params.append(dosage)
        if frequency is not None:
            update_fields.append("frequency = %s")
            params.append(frequency)
        if start_date is not None:
            update_fields.append("start_date = %s")
            params.append(start_date)
        if end_date is not None:
            update_fields.append("end_date = %s")
            params.append(end_date)
        if note is not None:
            update_fields.append("note = %s")
            params.append(note)
        if medication_type is not None:
            update_fields.append("medication_type = %s")
            params.append(medication_type)
        if updated_by is not None:
            update_fields.append("updated_by = %s")
            params.append(updated_by)
        if audit_reason is not None:
            update_fields.append("audit_reason = %s")
            params.append(audit_reason)

        if not update_fields:
            raise ValueError("No fields to update")

        update_fields.append("updated_at = NOW()")
        params.extend([medication_id, user_id])

        query = f"""
            UPDATE medications
            SET {', '.join(update_fields)}
            WHERE id = %s AND user_id = %s AND COALESCE(is_deleted, FALSE) = FALSE
            RETURNING id, user_id, medication_id, medication_name, dosage, frequency,
                      medication_type, start_date, end_date, note, created_by, creator_id,
                      role_id, progress, status, api_created_at, created_at, updated_at,
                      synced_at, is_user_created, stopped_reason, stopped_at, stopped_by,
                      is_paused, paused_reason, paused_at, paused_by, pause_until, audit_reason
        """

        async with self.conn.cursor() as cur:
            await cur.execute(query, params)
            row = await cur.fetchone()
            return dict(row) if row else None

    async def stop_medication(
        self,
        medication_id: int,
        user_id: int,
        stopped_by: str,
        stopped_reason: Optional[str] = None,
        end_date: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Stop/discontinue a medication.

        Args:
            medication_id: The medication record ID
            user_id: The user ID (for verification)
            stopped_by: Who stopped the medication
            stopped_reason: Reason for stopping (optional)
            end_date: When to end the medication (optional, defaults to today)

        Returns:
            The updated medication dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE medications
                SET status = 0,
                    stopped_by = %s,
                    stopped_reason = %s,
                    stopped_at = NOW(),
                    end_date = COALESCE(%s, CURRENT_DATE),
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s AND COALESCE(is_deleted, FALSE) = FALSE
                RETURNING id, user_id, medication_id, medication_name, dosage, frequency,
                          medication_type, start_date, end_date, note, created_by, creator_id,
                          role_id, progress, status, api_created_at, created_at, updated_at,
                          synced_at, is_user_created, stopped_reason, stopped_at, stopped_by,
                          is_paused, paused_reason, paused_at, paused_by, pause_until, audit_reason
                """,
                (stopped_by, stopped_reason, end_date, stopped_by, stopped_reason, medication_id, user_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def reactivate_medication(
        self,
        medication_id: int,
        user_id: int,
        reactivated_by: str,
        audit_reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Reactivate a stopped medication.

        Args:
            medication_id: The medication record ID
            user_id: The user ID (for verification)
            reactivated_by: Who reactivated the medication

        Returns:
            The updated medication dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE medications
                SET status = 1,
                    stopped_by = NULL,
                    stopped_reason = NULL,
                    stopped_at = NULL,
                    end_date = NULL,
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s AND COALESCE(is_deleted, FALSE) = FALSE
                RETURNING id, user_id, medication_id, medication_name, dosage, frequency,
                          medication_type, start_date, end_date, note, created_by, creator_id,
                          role_id, progress, status, api_created_at, created_at, updated_at,
                          synced_at, is_user_created, stopped_reason, stopped_at, stopped_by,
                          is_paused, paused_reason, paused_at, paused_by, pause_until, audit_reason
                """,
                (reactivated_by, audit_reason, medication_id, user_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def pause_medication(
        self,
        medication_id: int,
        user_id: int,
        paused_by: str,
        paused_reason: Optional[str] = None,
        pause_until: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Pause a medication temporarily.

        Args:
            medication_id: The medication record ID
            user_id: The user ID (for verification)
            paused_by: Who paused the medication
            paused_reason: Reason for pausing (optional)
            pause_until: Expected resume date (optional)

        Returns:
            The updated medication dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE medications
                SET is_paused = TRUE,
                    paused_by = %s,
                    paused_reason = %s,
                    paused_at = NOW(),
                    pause_until = %s,
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s AND status = 1 AND COALESCE(is_deleted, FALSE) = FALSE
                RETURNING id, user_id, medication_id, medication_name, dosage, frequency,
                          medication_type, start_date, end_date, note, created_by, creator_id,
                          role_id, progress, status, api_created_at, created_at, updated_at,
                          synced_at, is_user_created, stopped_reason, stopped_at, stopped_by,
                          is_paused, paused_reason, paused_at, paused_by, pause_until, audit_reason
                """,
                (paused_by, paused_reason, pause_until, paused_by, paused_reason, medication_id, user_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def resume_medication(
        self,
        medication_id: int,
        user_id: int,
        resumed_by: str,
        audit_reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Resume a paused medication.

        Args:
            medication_id: The medication record ID
            user_id: The user ID (for verification)
            resumed_by: Who resumed the medication

        Returns:
            The updated medication dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE medications
                SET is_paused = FALSE,
                    paused_by = NULL,
                    paused_reason = NULL,
                    paused_at = NULL,
                    pause_until = NULL,
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s AND is_paused = TRUE AND COALESCE(is_deleted, FALSE) = FALSE
                RETURNING id, user_id, medication_id, medication_name, dosage, frequency,
                          medication_type, start_date, end_date, note, created_by, creator_id,
                          role_id, progress, status, api_created_at, created_at, updated_at,
                          synced_at, is_user_created, stopped_reason, stopped_at, stopped_by,
                          is_paused, paused_reason, paused_at, paused_by, pause_until, audit_reason
                """,
                (resumed_by, audit_reason, medication_id, user_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def delete_medication(
        self,
        medication_id: int,
        user_id: int,
        deleted_by: str,
        audit_reason: Optional[str] = None,
    ) -> bool:
        """
        Delete a user-created medication (only allowed for user-created entries).

        Args:
            medication_id: The medication record ID
            user_id: The user ID (for verification)

        Returns:
            True if deleted, False otherwise
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE medications
                SET is_deleted = TRUE,
                    deleted_by = %s,
                    deleted_at = NOW(),
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s AND is_user_created = TRUE
                  AND COALESCE(is_deleted, FALSE) = FALSE
                """,
                (deleted_by, deleted_by, audit_reason, medication_id, user_id)
            )
            return cur.rowcount > 0

    async def get_medication_history(
        self,
        user_id: int,
        medication_id: Optional[int] = None
    ) -> List[Dict[str, Any]]:
        """
        Get medication change history for a user.

        Args:
            user_id: The user ID
            medication_id: Optional specific medication record ID to filter by

        Returns:
            List of medication history dicts
        """
        query = """
            SELECT
                h.id, h.medication_record_id, h.user_id, h.medication_id,
                h.medication_name, h.dosage, h.frequency, h.medication_type,
                h.start_date, h.end_date, h.note, h.created_by, h.creator_id,
                h.role_id, h.progress, h.status, h.action_type, h.action_reason,
                h.action_by, h.action_at, h.created_at
            FROM medication_history h
            WHERE h.user_id = %s
        """

        params = [user_id]

        if medication_id:
            query += " AND h.medication_record_id = %s"
            params.append(medication_id)

        query += " ORDER BY h.action_at DESC"

        async with self.conn.cursor() as cur:
            await cur.execute(query, params)
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def get_sync_history(
        self,
        user_id: int,
        limit: int = 10
    ) -> List[Dict[str, Any]]:
        """
        Get sync history for a user.

        Args:
            user_id: The user ID
            limit: Maximum number of records to return

        Returns:
            List of sync log dicts
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, user_id, sync_type, sync_status, records_synced, error_message,
                    sync_started_at, sync_completed_at, created_at
                FROM api_sync_log
                WHERE user_id = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (user_id, limit)
            )
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def get_questionnaire_template(self) -> List[Dict[str, Any]]:
        """Fetch all questionnaire topics and their associated questions."""
        query = """
            SELECT 
                qt.topic_id, qt.topic_name, qt.topic_order,
                qq.question_id, qq.description as text, qq.optional_type,
                qq.optionals, qq.question_order, qq.is_mandatory, qq.metadata
            FROM questionnaire_topics qt
            LEFT JOIN questionnaire_questions qq ON qt.topic_id = qq.topic_id
            ORDER BY qt.topic_order, qq.question_order
        """
        async with self.conn.cursor() as cur:
            await cur.execute(query)
            rows = await cur.fetchall()
            return [dict(row) for row in rows]
