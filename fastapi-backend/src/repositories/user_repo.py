from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

import psycopg.rows

from .base import BaseRepository

logger = logging.getLogger(__name__)


class UserRepository(BaseRepository):

    async def ensure_user(self, user_id: str, fetch_profile: bool = True) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO users (id) VALUES (%s) ON CONFLICT (id) DO NOTHING",
                (user_id,),
            )

    async def create_user(self, user_id: str, external_id: Optional[str]) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO users (id, external_id) VALUES (%s, %s) ON CONFLICT (id) DO NOTHING",
                (user_id, external_id),
            )

    async def get_or_create_by_cognito(self, cognito_sub: str, phone: str) -> tuple[int, bool]:
        """
        Resolves a verified Cognito identity to a users.id, creating both the users
        row and its patient_auth link on first login (self-signup — there is no
        pre-existing record to match against otherwise). Returns (user_id, is_new) —
        callers use is_new to trigger one-time setup (e.g. auto-assigning a doctor)
        that should only happen for a genuinely new patient, not a repeat login.

        Order: cognito_sub match (fast path, repeat login) -> phone match (patient
        reinstalled the app / got a new Cognito sub for the same phone number,
        relink cognito_sub) -> create new patient. The unique constraints on
        patient_auth.cognito_sub/phone plus ON CONFLICT DO NOTHING + reselect make
        the create path race-safe against a duplicate concurrent signup attempt
        (e.g. a retried OTP submission) instead of a plain check-then-insert.
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT user_id FROM patient_auth WHERE cognito_sub = %s",
                (cognito_sub,),
            )
            row = await cur.fetchone()
            if row:
                await cur.execute(
                    "UPDATE patient_auth SET last_login_at = now() WHERE user_id = %s",
                    (row[0],),
                )
                return row[0], False

            await cur.execute(
                "SELECT user_id FROM patient_auth WHERE phone = %s",
                (phone,),
            )
            row = await cur.fetchone()
            if row:
                await cur.execute(
                    "UPDATE patient_auth SET cognito_sub = %s, last_login_at = now() "
                    "WHERE user_id = %s",
                    (cognito_sub, row[0]),
                )
                return row[0], False

            await cur.execute("INSERT INTO users DEFAULT VALUES RETURNING id")
            new_user_id = (await cur.fetchone())[0]

            # Bare ON CONFLICT DO NOTHING catches a violation on EITHER unique
            # constraint (cognito_sub or phone) — Postgres allows only one
            # conflict *target* per statement, but the bare form applies to any
            # constraint. If this loses the race, new_user_id is left as an
            # orphaned users row (harmless: no patient_auth link, no clinical
            # data, never returned to any caller) rather than creating a
            # duplicate patient for the same login identity.
            await cur.execute(
                """
                INSERT INTO patient_auth (user_id, cognito_sub, phone, last_login_at)
                VALUES (%s, %s, %s, now())
                ON CONFLICT DO NOTHING
                RETURNING user_id
                """,
                (new_user_id, cognito_sub, phone),
            )
            inserted = await cur.fetchone()
            if inserted:
                return inserted[0], True

            # Lost the race to a concurrent request — resolve to whichever row won.
            await cur.execute(
                "SELECT user_id FROM patient_auth WHERE cognito_sub = %s OR phone = %s",
                (cognito_sub, phone),
            )
            row = await cur.fetchone()
            return row[0], False

    async def upsert_profile(self, user_id: str, profile: Dict[str, Any]) -> None:
        await self.ensure_user(user_id, fetch_profile=False)

        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO user_profiles
                  (user_id, display_name, email, phone, tz, locale, dob, sex,
                   height_cm, weight_kg, avatar_url,
                   first_name, last_name, address, state, city, zipcode, country, age,
                   is_diabetic, diabetic_duration, is_on_insulin, is_on_medication, hba1c_value,
                   body_fat_percentage, cutaneous_fat, visceral_fat,
                   preferred_languages, push_token, doctor_code, call_token,
                   order_status, appointment_status, report_status, sample_collection_status,
                   schedule_status, home_view_status, chat_user_status, webchat, mobilechat,
                   appointment_datetime, plan_name, plan_expiry_date, delivery_status, delivery_date, note,
                   created_at, updated_at)
                VALUES
                  (%(user_id)s, %(display_name)s, %(email)s, %(phone)s, %(tz)s, %(locale)s,
                   %(dob)s, %(sex)s, %(height_cm)s, %(weight_kg)s, %(avatar_url)s,
                   %(first_name)s, %(last_name)s, %(address)s, %(state)s, %(city)s, %(zipcode)s, %(country)s, %(age)s,
                   %(is_diabetic)s, %(diabetic_duration)s, %(is_on_insulin)s, %(is_on_medication)s, %(hba1c_value)s,
                   %(body_fat_percentage)s, %(cutaneous_fat)s, %(visceral_fat)s,
                   %(preferred_languages)s, %(push_token)s, %(doctor_code)s, %(call_token)s,
                   %(order_status)s, %(appointment_status)s, %(report_status)s, %(sample_collection_status)s,
                   %(schedule_status)s, %(home_view_status)s, %(chat_user_status)s, %(webchat)s, %(mobilechat)s,
                   %(appointment_datetime)s, %(plan_name)s, %(plan_expiry_date)s, %(delivery_status)s, %(delivery_date)s, %(note)s,
                   now(), now())
                ON CONFLICT (user_id) DO UPDATE SET
                  display_name = EXCLUDED.display_name,
                  email        = EXCLUDED.email,
                  phone        = EXCLUDED.phone,
                  tz           = EXCLUDED.tz,
                  locale       = EXCLUDED.locale,
                  dob          = EXCLUDED.dob,
                  sex          = EXCLUDED.sex,
                  height_cm    = EXCLUDED.height_cm,
                  weight_kg    = EXCLUDED.weight_kg,
                  avatar_url   = EXCLUDED.avatar_url,
                  first_name   = EXCLUDED.first_name,
                  last_name    = EXCLUDED.last_name,
                  address      = EXCLUDED.address,
                  state        = EXCLUDED.state,
                  city         = EXCLUDED.city,
                  zipcode      = EXCLUDED.zipcode,
                  country      = EXCLUDED.country,
                  age          = EXCLUDED.age,
                  is_diabetic  = EXCLUDED.is_diabetic,
                  diabetic_duration = EXCLUDED.diabetic_duration,
                  is_on_insulin = EXCLUDED.is_on_insulin,
                  is_on_medication = EXCLUDED.is_on_medication,
                  hba1c_value  = EXCLUDED.hba1c_value,
                  body_fat_percentage = EXCLUDED.body_fat_percentage,
                  cutaneous_fat = EXCLUDED.cutaneous_fat,
                  visceral_fat = EXCLUDED.visceral_fat,
                  preferred_languages = EXCLUDED.preferred_languages,
                  push_token   = EXCLUDED.push_token,
                  doctor_code  = EXCLUDED.doctor_code,
                  call_token   = COALESCE(EXCLUDED.call_token, user_profiles.call_token),
                  order_status = EXCLUDED.order_status,
                  appointment_status = EXCLUDED.appointment_status,
                  report_status = EXCLUDED.report_status,
                  sample_collection_status = EXCLUDED.sample_collection_status,
                  schedule_status = EXCLUDED.schedule_status,
                  home_view_status = EXCLUDED.home_view_status,
                  chat_user_status = EXCLUDED.chat_user_status,
                  webchat      = EXCLUDED.webchat,
                  mobilechat   = EXCLUDED.mobilechat,
                  appointment_datetime = EXCLUDED.appointment_datetime,
                  plan_name    = EXCLUDED.plan_name,
                  plan_expiry_date = EXCLUDED.plan_expiry_date,
                  delivery_status = EXCLUDED.delivery_status,
                  delivery_date = EXCLUDED.delivery_date,
                  note         = EXCLUDED.note,
                  updated_at   = now()
                """,
                {"user_id": user_id, **profile},
            )

    async def update_call_token(self, user_id: str, call_token: str, device_type: Optional[str] = None) -> None:
        await self.ensure_user(user_id, fetch_profile=True)

        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO user_profiles (user_id, call_token, device_type, created_at, updated_at)
                VALUES (%s, %s, %s, now(), now())
                ON CONFLICT (user_id) DO UPDATE SET
                  call_token = EXCLUDED.call_token,
                  device_type = COALESCE(EXCLUDED.device_type, user_profiles.device_type),
                  updated_at = now()
                """,
                (user_id, call_token, device_type),
            )

    async def get_user_protocol(self, user_id: str) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT user_protocol
                FROM user_protocols
                WHERE user_id = %s
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (int(user_id),),
            )
            row = await cur.fetchone()
            return row["user_protocol"] if row else None

    async def get_user_profile(self, user_id: str) -> Optional[Dict[str, Any]]:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT 
                    up.user_id,
                    up.display_name,
                    up.email,
                    up.phone,
                    up.dob,
                    up.sex,
                    up.height_cm,
                    up.weight_kg,
                    up.age,
                    up.is_diabetic,
                    up.diabetic_duration,
                    up.is_on_insulin,
                    up.is_on_medication,
                    up.hba1c_value,
                    u.clinical_phenotype, u.target_thresholds
                FROM user_profiles up
                JOIN users u ON u.id = up.user_id
                WHERE up.user_id = %s
                """,
                (int(user_id),),
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def update_patient_targets(
        self,
        user_id: str,
        phenotype: Optional[str],
        thresholds: Optional[dict],
        updated_by: str,
        audit_reason: Optional[str] = None,
    ) -> None:
        import json
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE users 
                SET clinical_phenotype = COALESCE(%s, clinical_phenotype),
                    target_thresholds = COALESCE(%s::jsonb, target_thresholds),
                    clinical_targets_updated_by = %s,
                    clinical_targets_audit_reason = %s,
                    clinical_targets_updated_at = NOW()
                WHERE id = %s
                """,
                (phenotype, json.dumps(thresholds) if thresholds else None, updated_by, audit_reason, str(user_id)),
            )

    async def get_user_timezone(self, user_id: str) -> Optional[str]:
        """Return the IANA timezone string from user_profiles.tz, or None."""
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT tz FROM user_profiles WHERE user_id = %s",
                (int(user_id),),
            )
            row = await cur.fetchone()
            return row["tz"] if row and row["tz"] else None

    async def get_tracked_users(self, tracker_user_id: str) -> List[Dict[str, Any]]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    u.id,
                    up.display_name,
                    ur.relationship_type as relationship
                FROM user_relationships ur
                JOIN users u ON ur.tracked_user_id = u.id
                LEFT JOIN user_profiles up ON u.id = up.user_id
                WHERE ur.tracker_user_id = %s
                ORDER BY up.display_name
                """,
                (int(tracker_user_id),),
            )
            rows = await cur.fetchall()
            return [
                {
                    "id": str(row["id"]),
                    "display_name": row["display_name"],
                    "relationship_type": row["relationship"],
                }
                for row in rows
            ]
