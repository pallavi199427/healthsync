from __future__ import annotations

from typing import Any, Dict, List

from .base import BaseRepository


class DeviceRepository(BaseRepository):

    async def upsert_cgm_sensor(self, user_id: str, data: Dict[str, Any]) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO cgm_sensors
                  (user_id, sensor_serial, device_id, vendor, paired_at, paired_tz, expires_at, status, device_type, session_started_at, created_at, updated_at)
                VALUES
                  (%s, %s, %s, %s, %s::timestamptz, %s, %s::timestamptz, %s, %s, %s::timestamptz, now(), now())
                ON CONFLICT (user_id, sensor_serial) DO UPDATE SET
                  device_id = EXCLUDED.device_id,
                  vendor    = EXCLUDED.vendor,
                  paired_at = EXCLUDED.paired_at,
                  paired_tz = EXCLUDED.paired_tz,
                  expires_at= EXCLUDED.expires_at,
                  status    = EXCLUDED.status,
                  device_type = EXCLUDED.device_type,
                  session_started_at = EXCLUDED.session_started_at,
                  updated_at= now()
                """,
                (
                    user_id,
                    data.get("sensorSerial"),
                    data.get("device_id"),
                    data.get("vendor"),
                    data.get("pairedAt"),
                    data.get("pairedTz"),
                    data.get("expiresAt"),
                    data.get("status") or "active",
                    data.get("deviceType") or "CGM",
                    data.get("sessionStartedAt"),
                ),
            )

    async def upsert_fitness_band(self, user_id: str, data: Dict[str, Any]) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO fitness_bands
                  (user_id, band_serial, name, device_id, vendor, paired_at, paired_tz, status, device_type, session_started_at, expires_at, created_at, updated_at)
                VALUES
                  (%s, %s, %s, %s, %s, %s::timestamptz, %s, %s, %s, %s::timestamptz, %s::timestamptz, now(), now())
                ON CONFLICT (user_id, band_serial) DO UPDATE SET
                  name       = EXCLUDED.name,
                  device_id  = EXCLUDED.device_id,
                  vendor     = EXCLUDED.vendor,
                  paired_at  = EXCLUDED.paired_at,
                  paired_tz  = EXCLUDED.paired_tz,
                  status     = EXCLUDED.status,
                  device_type = EXCLUDED.device_type,
                  session_started_at = EXCLUDED.session_started_at,
                  expires_at = EXCLUDED.expires_at,
                  updated_at = now()
                """,
                (
                    user_id,
                    data.get("bandSerial"),
                    data.get("name"),
                    data.get("device_id"),
                    data.get("vendor"),
                    data.get("pairedAt"),
                    data.get("pairedTz"),
                    data.get("status") or "active",
                    data.get("deviceType") or "BLE",
                    data.get("sessionStartedAt"),
                    data.get("expiresAt"),
                ),
            )

    async def insert_fitness_band_battery(self, user_id: str, band_serial: str, level_percent: float, ts: int) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO fitness_band_batteries
                  (user_id, band_serial, ts, level_percent, updated_at)
                VALUES
                  (%s, %s, %s, %s, now())
                ON CONFLICT (user_id, band_serial, ts) DO UPDATE SET
                  level_percent = EXCLUDED.level_percent,
                  updated_at    = EXCLUDED.updated_at
                """,
                (user_id, band_serial, ts, level_percent),
            )

    async def check_device_ownership(self, serial: str, user_id: str, device_type: str) -> Dict[str, Any]:
        async with self.conn.cursor() as cur:
            if device_type.upper() == "CGM":
                await cur.execute(
                    "SELECT user_id, status FROM cgm_sensors WHERE sensor_serial = %s",
                    (serial,),
                )
            else:
                await cur.execute(
                    "SELECT user_id, status FROM fitness_bands WHERE band_serial = %s",
                    (serial,),
                )

            row = await cur.fetchone()

            if not row:
                return {"is_new": True, "is_same_user": False, "existing_user_id": None, "status": None}

            existing_user_id = str(row["user_id"])
            return {
                "is_new": False,
                "is_same_user": existing_user_id == user_id,
                "existing_user_id": existing_user_id,
                "status": row["status"],
            }

    async def get_devices_history(self, user_id: str, include_inactive: bool = True) -> List[Dict[str, Any]]:
        async with self.conn.cursor() as cur:
            if include_inactive:
                await cur.execute(
                    """
                    SELECT user_id, mapped_at, name as device_type, id as device_id,
                           session_started_at, expires_at, status, created_at, updated_at,
                           table_source, battery_level, battery_updated_at
                    FROM devices_history
                    WHERE user_id = %s
                    ORDER BY mapped_at DESC
                    """,
                    (user_id,),
                )
            else:
                await cur.execute(
                    """
                    SELECT user_id, mapped_at, name as device_type, id as device_id,
                           session_started_at, expires_at, status, created_at, updated_at,
                           table_source, battery_level, battery_updated_at
                    FROM devices_history
                    WHERE user_id = %s AND status = 'active'
                    ORDER BY mapped_at DESC
                    """,
                    (user_id,),
                )

            rows = await cur.fetchall()
            return [
                {
                    "user_id": row["user_id"],
                    "mappedAt": row["mapped_at"],
                    "deviceType": row["device_type"],
                    "device_id": row["device_id"],
                    "sessionStartedAt": row["session_started_at"],
                    "expiresAt": row["expires_at"],
                    "status": row["status"],
                    "createdAt": row["created_at"],
                    "updatedAt": row["updated_at"],
                    "tableSource": row["table_source"],
                    "batteryLevel": row["battery_level"],
                    "batteryUpdatedAt": row["battery_updated_at"],
                }
                for row in rows
            ]
