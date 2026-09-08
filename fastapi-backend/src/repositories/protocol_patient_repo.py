from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import psycopg.rows

from .base import BaseRepository


class ProtocolPatientRepository(BaseRepository):
    """Protocol patient history backed by the protocol_records table."""

    async def add_protocol(
        self,
        patient_name: str,
        patient_id: str,
        enhanced_baseline: Dict[str, Any],
        complete_protocol: Dict[str, Any],
        weekly_progression: Dict[str, Any],
        doctor_decisions: Dict[str, Any],
        program_config: Dict[str, Any],
    ) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO protocol_records
                  (patient_name, patient_id, generated_at,
                   enhanced_baseline, complete_protocol,
                   weekly_progression, doctor_decisions, program_config)
                VALUES (%s, %s, now(), %s, %s, %s, %s, %s)
                """,
                (
                    patient_name,
                    patient_id,
                    json.dumps(enhanced_baseline),
                    json.dumps(complete_protocol),
                    json.dumps(weekly_progression),
                    json.dumps(doctor_decisions),
                    json.dumps(program_config),
                ),
            )

    async def get_patient(self, patient_name: str) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT patient_name, patient_id,
                       enhanced_baseline, complete_protocol,
                       weekly_progression, doctor_decisions, program_config,
                       generated_at
                FROM protocol_records
                WHERE patient_name = %s
                ORDER BY generated_at ASC
                """,
                (patient_name,),
            )
            rows = await cur.fetchall()
        if not rows:
            return None
        protocols = [
            {
                "generated_at": r["generated_at"].isoformat(),
                "enhanced_baseline": r["enhanced_baseline"],
                "protocol": r["complete_protocol"],
                "weekly_progression": r["weekly_progression"],
                "doctor_decisions": r["doctor_decisions"],
                "program_config": r["program_config"],
            }
            for r in rows
        ]
        return {
            "name": patient_name,
            "protocols": protocols,
            "last_updated": protocols[-1]["generated_at"] if protocols else None,
        }

    async def get_latest_protocol(self, patient_name: str) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT enhanced_baseline, complete_protocol,
                       weekly_progression, doctor_decisions, program_config,
                       generated_at
                FROM protocol_records
                WHERE patient_name = %s
                ORDER BY generated_at DESC
                LIMIT 1
                """,
                (patient_name,),
            )
            row = await cur.fetchone()
        if not row:
            return None
        return {
            "generated_at": row["generated_at"].isoformat(),
            "enhanced_baseline": row["enhanced_baseline"],
            "protocol": row["complete_protocol"],
            "weekly_progression": row["weekly_progression"],
            "doctor_decisions": row["doctor_decisions"],
            "program_config": row["program_config"],
        }

    async def get_protocol_history(self, patient_name: str) -> List[Dict[str, Any]]:
        patient = await self.get_patient(patient_name)
        return patient["protocols"] if patient else []

    async def get_all_patients(self) -> List[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT patient_name,
                       MIN(generated_at) AS created_at,
                       MAX(generated_at) AS last_updated,
                       COUNT(*)          AS protocol_count
                FROM protocol_records
                GROUP BY patient_name
                ORDER BY patient_name
                """
            )
            rows = await cur.fetchall()
        return [
            {
                "name": r["patient_name"],
                "created_at": r["created_at"].isoformat(),
                "last_updated": r["last_updated"].isoformat(),
                "protocol_count": r["protocol_count"],
            }
            for r in rows
        ]

    async def count_patients(self) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute("SELECT COUNT(DISTINCT patient_name) FROM protocol_records")
            row = await cur.fetchone()
        return row[0] if row else 0

    async def count_patients_with_protocols(self) -> int:
        return await self.count_patients()
