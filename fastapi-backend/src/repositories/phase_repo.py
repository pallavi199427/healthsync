"""
Phase Repository
================
All raw SQL for patient_phase_tracking and patient_phase_history.
Follows the exact pattern of repositories/journey.py:
  - Static methods only
  - Raw psycopg AsyncConnection
  - dict_row via pool kwargs (no manual casting needed)
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from psycopg import AsyncConnection

logger = logging.getLogger(__name__)


class PhaseRepository:
    """Database access layer for the Phase Progression Engine."""

    # ──────────────────────────── Read ────────────────────────────────────

    @staticmethod
    async def get_phase_record(conn: AsyncConnection, user_id: int) -> Optional[dict]:
        """Fetch the single patient_phase_tracking row for a user."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, user_id, current_phase, phase_status,
                    phase_started_at, phase_deadline_at,
                    data_tier, cgm_days_available,
                    last_lab_hba1c, last_lab_hba1c_date,
                    personalized_targets, baseline_locked,
                    reversal_score, score_breakdown,
                    last_evaluated_at, created_at, updated_at
                FROM patient_phase_tracking
                WHERE user_id = %s
                """,
                (user_id,),
            )
            return await cur.fetchone()

    @staticmethod
    async def get_phase_history(
        conn: AsyncConnection, user_id: int, limit: int = 10
    ) -> list[dict]:
        """Return recent phase transition events for a user, newest first."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, user_id, from_phase, to_phase,
                       from_status, to_status, reason,
                       changed_by, score_at_change, notes, changed_at
                FROM patient_phase_history
                WHERE user_id = %s
                ORDER BY changed_at DESC
                LIMIT %s
                """,
                (user_id, limit),
            )
            return await cur.fetchall() or []

    @staticmethod
    async def get_all_active_patients(conn: AsyncConnection) -> list[int]:
        """Return all user_ids enrolled in the phase engine (for the nightly cron)."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT user_id FROM patient_phase_tracking
                ORDER BY user_id ASC
                """
            )
            rows = await cur.fetchall() or []
        return [r["user_id"] for r in rows]

    @staticmethod
    async def get_data_sufficiency(
        conn: AsyncConnection, user_id: int
    ) -> dict[str, Any]:
        """
        Aggregate all data sources needed by the phase evaluator.

        Returns a dict with:
            cgm_days            int   — distinct good-coverage CGM days (last 14d)
            mean_glucose_mgdl   float — mean CGM glucose (last 14d), or None
            tir_pct_14d         float — TIR % (last 14d), or None
            latest_weight_kg    float — most recent body_metrics weight, or None
            latest_vfa_cm2      float — most recent calculated VFA, or None
            last_lab_hba1c      float — most recent report-extracted HbA1c, or None
            last_lab_hba1c_date date  — date of that result, or None
            lab_is_fresh        bool  — True if lab result < 90 days old
        """
        result: dict[str, Any] = {
            "cgm_days": 0,
            "mean_glucose_mgdl": None,
            "tir_pct_14d": None,
            "latest_weight_kg": None,
            "latest_vfa_cm2": None,
            "last_lab_hba1c": None,
            "last_lab_hba1c_date": None,
            "lab_is_fresh": False,
        }

        # ── CGM: count proper days (>=8 readings) in last 14 days ─────────
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (
                        WHERE daily_count >= 8
                    )::int                          AS cgm_days,
                    AVG(daily_avg)                  AS mean_glucose_mgdl,
                    100.0 * SUM(
                        CASE WHEN daily_tir_count > 0
                             THEN daily_tir_count::float / daily_count
                             ELSE 0 END
                    ) / NULLIF(COUNT(*) FILTER (WHERE daily_count >= 8), 0)
                                                    AS tir_pct_14d
                FROM (
                    SELECT
                        ts::date                                        AS day,
                        COUNT(*)                                        AS daily_count,
                        AVG(mgdl)                                       AS daily_avg,
                        COUNT(*) FILTER (WHERE mgdl BETWEEN %s AND %s) AS daily_tir_count
                    FROM cgm_points
                    WHERE user_id = %s
                      AND ts >= NOW() - INTERVAL '14 days'
                    GROUP BY ts::date
                ) sub
                """,
                # tir_low and tir_high placeholders — filled from ClinicalConfig at call site
                # but we default here to 70/180 to keep repo independent of config
                (70, 180, user_id),
            )
            row = await cur.fetchone()
            if row:
                result["cgm_days"]          = row["cgm_days"] or 0
                result["mean_glucose_mgdl"] = float(row["mean_glucose_mgdl"]) if row["mean_glucose_mgdl"] else None
                result["tir_pct_14d"]       = float(row["tir_pct_14d"]) if row["tir_pct_14d"] else None

        # ── Latest body metrics ───────────────────────────────────────────
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT weight, vfa_cm2
                FROM body_metrics
                WHERE user_id = %s
                ORDER BY measured_date DESC
                LIMIT 1
                """,
                (user_id,),
            )
            bm = await cur.fetchone()
            if bm:
                result["latest_weight_kg"] = float(bm["weight"]) if bm["weight"] else None
                result["latest_vfa_cm2"]   = float(bm["vfa_cm2"]) if bm["vfa_cm2"] else None

        # ── Latest lab HbA1c from user_reports ───────────────────────────
        # We look for report_json->>'hba1c' at the top level first,
        # then report_json->'biomarkers'->>'hba1c' as a fallback.
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    COALESCE(
                        (report_json->'analysis'->'rawData'->'HbA1c'->>'value')::numeric,
                        (report_json->'analysis'->'analysisInput'->>'HbA1c')::numeric,
                        (report_json->>'hba1c')::numeric
                    )                      AS hba1c_val,
                    report_date
                FROM user_reports
                WHERE user_id = %s
                  AND report_json IS NOT NULL
                  AND report_json::text NOT IN ('{}', 'null', '')
                  AND COALESCE(
                        (report_json->'analysis'->'rawData'->'HbA1c'->>'value')::numeric,
                        (report_json->'analysis'->'analysisInput'->>'HbA1c')::numeric,
                        (report_json->>'hba1c')::numeric
                      ) IS NOT NULL
                ORDER BY report_date DESC NULLS LAST
                LIMIT 1
                """,
                (user_id,),
            )
            lab = await cur.fetchone()
            if lab and lab["hba1c_val"]:
                result["last_lab_hba1c"]      = float(lab["hba1c_val"])
                result["last_lab_hba1c_date"] = lab["report_date"]
                if lab["report_date"]:
                    age_days = (datetime.now(timezone.utc).date() - lab["report_date"]).days
                    result["lab_is_fresh"] = age_days <= 90  # matches config default

        return result

    # ──────────────────────────── Write ───────────────────────────────────

    @staticmethod
    async def enroll_patient(conn: AsyncConnection, user_id: int, changed_by: str = "system") -> dict:
        """
        Create the Phase 1 tracking row for a newly enrolled patient.
        Idempotent: does nothing if row already exists.
        Also writes the first patient_phase_history entry.
        """
        async with conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO patient_phase_tracking
                    (user_id, current_phase, phase_status, phase_started_at)
                VALUES (%s, 1, 'AWAITING_DATA', NOW())
                ON CONFLICT (user_id) DO NOTHING
                RETURNING id, user_id, current_phase, phase_status, created_at
                """,
                (user_id,),
            )
            row = await cur.fetchone()

        if row:
            # Write audit log entry
            await PhaseRepository._write_history(
                conn,
                user_id=user_id,
                from_phase=None,
                to_phase=1,
                from_status=None,
                to_status="AWAITING_DATA",
                reason="enrolled",
                changed_by=changed_by,
            )

        return await PhaseRepository.get_phase_record(conn, user_id)

    @staticmethod
    async def lock_baseline(
        conn: AsyncConnection,
        user_id: int,
        targets: dict,
        changed_by: str,
    ) -> Optional[dict]:
        """
        One-time write of personalized_targets JSONB.
        Advances patient from Phase 1 → Phase 2 simultaneously.
        Guard: will NOT overwrite if baseline_locked is already TRUE.
        """
        async with conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE patient_phase_tracking
                SET
                    personalized_targets = %s::jsonb,
                    baseline_locked      = TRUE,
                    current_phase        = 2,
                    phase_status         = 'ON_TRACK',
                    phase_started_at     = NOW(),
                    updated_at           = NOW()
                WHERE user_id = %s
                  AND baseline_locked = FALSE
                RETURNING current_phase, phase_status
                """,
                (json.dumps(targets), user_id),
            )
            updated = await cur.fetchone()

        if updated:
            await PhaseRepository._write_history(
                conn,
                user_id=user_id,
                from_phase=1,
                to_phase=2,
                from_status="AWAITING_DATA",
                to_status="ON_TRACK",
                reason="doctor_confirmed_baseline",
                changed_by=changed_by,
            )

        return await PhaseRepository.get_phase_record(conn, user_id)

    @staticmethod
    async def update_evaluation_result(
        conn: AsyncConnection,
        user_id: int,
        *,
        status: str,
        tier: str,
        cgm_days: int,
        score: int,
        breakdown: dict,
        lab_hba1c: Optional[float] = None,
        lab_date: Optional[Any] = None,
    ) -> None:
        """Write back the nightly evaluation result. Never advances phase (use advance_phase)."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE patient_phase_tracking
                SET
                    phase_status         = %s,
                    data_tier            = %s,
                    cgm_days_available   = %s,
                    reversal_score       = %s,
                    score_breakdown      = %s::jsonb,
                    last_lab_hba1c       = %s,
                    last_lab_hba1c_date  = %s,
                    last_evaluated_at    = NOW(),
                    updated_at           = NOW()
                WHERE user_id = %s
                """,
                (
                    status, tier, cgm_days, score,
                    json.dumps(breakdown),
                    lab_hba1c, lab_date,
                    user_id,
                ),
            )

    @staticmethod
    async def advance_phase(
        conn: AsyncConnection,
        user_id: int,
        *,
        new_phase: int,
        new_status: str,
        deadline_at: Optional[datetime],
        reason: str,
        changed_by: str,
        score: int = 0,
    ) -> Optional[dict]:
        """Increment phase and write audit history."""
        async with conn.cursor() as cur:
            # Read old phase/status for history
            await cur.execute(
                "SELECT current_phase, phase_status FROM patient_phase_tracking WHERE user_id = %s",
                (user_id,),
            )
            old = await cur.fetchone()
            if not old:
                return None

            await cur.execute(
                """
                UPDATE patient_phase_tracking
                SET
                    current_phase    = %s,
                    phase_status     = %s,
                    phase_started_at = NOW(),
                    phase_deadline_at= %s,
                    reversal_score   = %s,
                    updated_at       = NOW()
                WHERE user_id = %s
                """,
                (new_phase, new_status, deadline_at, score, user_id),
            )

        await PhaseRepository._write_history(
            conn,
            user_id=user_id,
            from_phase=old["current_phase"],
            to_phase=new_phase,
            from_status=old["phase_status"],
            to_status=new_status,
            reason=reason,
            changed_by=changed_by,
            score_at_change=score,
        )

        return await PhaseRepository.get_phase_record(conn, user_id)

    @staticmethod
    async def override_status(
        conn: AsyncConnection,
        user_id: int,
        *,
        new_status: str,
        changed_by: str,
        notes: str,
    ) -> Optional[dict]:
        """Doctor manually overrides a STALLED/LAGGING patient back to ON_TRACK."""
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT current_phase, phase_status, reversal_score FROM patient_phase_tracking WHERE user_id = %s",
                (user_id,),
            )
            old = await cur.fetchone()
            if not old:
                return None

            await cur.execute(
                """
                UPDATE patient_phase_tracking
                SET phase_status = %s, updated_at = NOW()
                WHERE user_id = %s
                """,
                (new_status, user_id),
            )

        await PhaseRepository._write_history(
            conn,
            user_id=user_id,
            from_phase=old["current_phase"],
            to_phase=old["current_phase"],
            from_status=old["phase_status"],
            to_status=new_status,
            reason="doctor_manual_override",
            changed_by=changed_by,
            score_at_change=old["reversal_score"],
            notes=notes,
        )

        return await PhaseRepository.get_phase_record(conn, user_id)

    @staticmethod
    async def mark_medications_tapered(
        conn: AsyncConnection, user_id: int, changed_by: str
    ) -> None:
        """Merge medications_tapered flag into personalized_targets JSONB."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE patient_phase_tracking
                SET
                    personalized_targets = personalized_targets || '{"medications_tapered": true}'::jsonb,
                    updated_at = NOW()
                WHERE user_id = %s
                """,
                (user_id,),
            )
        logger.info("Medications marked as tapered for user=%s by %s", user_id, changed_by)

    # ──────────────────────────── Internal ────────────────────────────────

    @staticmethod
    async def _write_history(
        conn: AsyncConnection,
        *,
        user_id: int,
        from_phase: Optional[int],
        to_phase: int,
        from_status: Optional[str],
        to_status: str,
        reason: str,
        changed_by: str,
        score_at_change: Optional[int] = None,
        notes: Optional[str] = None,
    ) -> None:
        async with conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO patient_phase_history
                    (user_id, from_phase, to_phase, from_status, to_status,
                     reason, changed_by, score_at_change, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    user_id, from_phase, to_phase,
                    from_status, to_status,
                    reason, changed_by,
                    score_at_change, notes,
                ),
            )
