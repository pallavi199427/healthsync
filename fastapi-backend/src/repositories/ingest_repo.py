from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Set, Union

from dateutil.parser import isoparse
from psycopg import sql

from .base import BaseRepository

logger = logging.getLogger(__name__)

_ALLOWED_STREAMS = {
    "bloodGlucose.cgm", "heartRate", "hrv.sdnn", "basalEnergyBurned",
    "respiratoryRate", "spo2", "bloodPressure.systolic", "bloodPressure.diastolic",
    "steps", "activeEnergyBurned", "distance.walkRun", "dietaryEnergyConsumed",
    "carbohydrates", "bodyTemperature",
}


def _days_covered(start_ts: Union[int, float, datetime, str], end_ts: Union[int, float, datetime, str]) -> Iterable[int]:
    def to_date(ts):
        if isinstance(ts, datetime):
            return ts.date()
        elif isinstance(ts, (int, float)):
            return datetime.fromtimestamp(ts, tz=timezone.utc).date()
        elif isinstance(ts, str):
            return isoparse(ts).date()
        raise TypeError(f"Invalid type for timestamp: {type(ts)}")

    s = to_date(start_ts)
    e = to_date(end_ts)
    if e < s:
        s, e = e, s
    cur = s
    one = timedelta(days=1)
    while cur <= e:
        yield cur.year * 10000 + cur.month * 100 + cur.day
        cur += one


def _values_clause(n_cols: int, n_rows: int) -> str:
    row = "(" + ",".join(["%s"] * n_cols) + ")"
    return ",".join([row] * n_rows)


def _flatten(rows: List[tuple]) -> tuple:
    return tuple(v for row in rows for v in row)


_UNIFORM_STREAM_TABLES: Dict[str, tuple] = {
    "heartRate": ("heart_rate_points", "bpm"),
    "hrv.sdnn": ("hrv_sdnn_points", "sdnn_ms"),
    "respiratoryRate": ("resp_rate_points", "breaths_per_min"),
    "spo2": ("spo2_points", "percent"),
    "distance.walkRun": ("distance_points", "meters"),
    "bodyTemperature": ("body_temperature_points", "celsius"),
}


class IngestRepository(BaseRepository):

    async def ingest_raw(self, user_id: str, samples: List[Dict[str, Any]], now: int) -> Set[int]:
        touched: Set[int] = set()

        # Validate up front so a bad type never depends on insertion order,
        # matching the caller's behavior of scanning the whole batch for bad types.
        for s in samples:
            t = s.get("type")
            if not t or (t not in _ALLOWED_STREAMS and not t.startswith("sleep.segment.")):
                raise ValueError(f"unsupported_type: {t}")

        # Group samples by destination so each table gets a single multi-row
        # INSERT instead of one round trip per sample.
        uniform_rows: Dict[str, List[tuple]] = defaultdict(list)
        cgm_rows: List[tuple] = []
        bp_rows: Dict[str, List[tuple]] = defaultdict(list)
        energy_rows: Dict[str, List[tuple]] = defaultdict(list)
        steps_rows: List[tuple] = []
        sleep_rows: List[tuple] = []
        # Max ts seen per (user, stream) this batch, to collapse cursor bumps.
        cursor_bumps: Dict[str, Any] = {}

        def bump(stream: str, ts):
            prev = cursor_bumps.get(stream)
            if prev is None or ts > prev:
                cursor_bumps[stream] = ts

        for s in samples:
            t = s["type"]
            start = s.get("start")
            end = s.get("end") or start
            source = s.get("source")
            device_id = s.get("device_id")
            sensor_serial = s.get("sensorSerial")
            value = s.get("value")

            for d in _days_covered(start, end):
                touched.add(d)

            if t == "bloodGlucose.cgm":
                cgm_rows.append((user_id, start, value, sensor_serial, source, device_id, now))
                bump("bloodGlucose.cgm", start)

            elif t in _UNIFORM_STREAM_TABLES:
                uniform_rows[t].append((user_id, start, end, value, source, device_id, now))
                bump(t, end)

            elif t in ("bloodPressure.systolic", "bloodPressure.diastolic"):
                # actual columns are lowercase (sbp_mmhg/dbp_mmhg); the old
                # unquoted f-string interpolation silently case-folded this,
                # sql.Identifier() would not, so match the real column names
                col = "sbp_mmhg" if t == "bloodPressure.systolic" else "dbp_mmhg"
                bp_rows[col].append((user_id, start, end, value, source, device_id, now))
                bump(t, end)

            elif t == "steps":
                steps_rows.append((user_id, start, end, int(value or 0), source, device_id, now))
                bump("steps", end)

            elif t in ("activeEnergyBurned", "basalEnergyBurned"):
                col = "kcal" if t == "activeEnergyBurned" else "basalEnergyBurned"
                energy_rows[col].append((user_id, start, end, value, source, device_id, now))
                bump("activeEnergyBurned", end)

            elif t.startswith("sleep.segment."):
                stage = ".".join(t.split(".")[2:]) or "unknown"
                sleep_rows.append((user_id, start, end, stage, source, device_id, now))
                bump("sleep.segment", end)

            elif t in ("dietaryEnergyConsumed", "carbohydrates"):
                continue

        async with self.conn.cursor() as cur:
            if cgm_rows:
                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO cgm_points (user_id, ts, mgdl, trend, status, sensor_serial, source, device_id, updated_at)
                        VALUES {values}
                        ON CONFLICT (user_id, ts) DO UPDATE SET
                          mgdl=EXCLUDED.mgdl, sensor_serial=COALESCE(EXCLUDED.sensor_serial, cgm_points.sensor_serial),
                          source=EXCLUDED.source, device_id=EXCLUDED.device_id, updated_at=EXCLUDED.updated_at
                        """
                    ).format(
                        values=sql.SQL(",").join(
                            sql.SQL("(%s, %s, %s, NULL, NULL, %s, %s, %s, %s)") for _ in cgm_rows
                        )
                    ),
                    _flatten(cgm_rows),
                )

            for t, (table, col) in _UNIFORM_STREAM_TABLES.items():
                rows = uniform_rows.get(t)
                if rows:
                    await cur.execute(
                        sql.SQL(
                            """
                            INSERT INTO {table} (user_id, start_ts, end_ts, {col}, source, device_id, updated_at)
                            VALUES {values}
                            ON CONFLICT (user_id, start_ts, end_ts) DO UPDATE SET
                              {col}=EXCLUDED.{col}, source=EXCLUDED.source, device_id=EXCLUDED.device_id, updated_at=EXCLUDED.updated_at
                            """
                        ).format(
                            table=sql.Identifier(table),
                            col=sql.Identifier(col),
                            values=sql.SQL(_values_clause(7, len(rows))),
                        ),
                        _flatten(rows),
                    )

            for col, rows in bp_rows.items():
                if rows:
                    await cur.execute(
                        sql.SQL(
                            """
                            INSERT INTO bp_points (user_id, start_ts, end_ts, {col}, source, device_id, updated_at)
                            VALUES {values}
                            ON CONFLICT (user_id, start_ts, end_ts) DO UPDATE SET
                               {col}=EXCLUDED.{col}, source=EXCLUDED.source, device_id=EXCLUDED.device_id, updated_at=EXCLUDED.updated_at
                            """
                        ).format(col=sql.Identifier(col), values=sql.SQL(_values_clause(7, len(rows)))),
                        _flatten(rows),
                    )

            if steps_rows:
                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO steps_points (user_id, start_ts, end_ts, steps, source, device_id, updated_at)
                        VALUES {values}
                        ON CONFLICT (user_id, start_ts, end_ts) DO UPDATE SET
                          steps=EXCLUDED.steps, source=EXCLUDED.source, device_id=EXCLUDED.device_id, updated_at=EXCLUDED.updated_at
                        """
                    ).format(values=sql.SQL(_values_clause(7, len(steps_rows)))),
                    _flatten(steps_rows),
                )

            for col, rows in energy_rows.items():
                if rows:
                    await cur.execute(
                        sql.SQL(
                            """
                            INSERT INTO energy_points (user_id, start_ts, end_ts, {col}, source, device_id, updated_at)
                            VALUES {values}
                            ON CONFLICT (user_id, start_ts, end_ts) DO UPDATE SET
                              {col}=EXCLUDED.{col}, source=EXCLUDED.source, device_id=EXCLUDED.device_id, updated_at=EXCLUDED.updated_at
                            """
                        ).format(col=sql.Identifier(col), values=sql.SQL(_values_clause(7, len(rows)))),
                        _flatten(rows),
                    )

            if sleep_rows:
                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO sleep_segments (user_id, start_ts, end_ts, stage, source, device_id, updated_at)
                        VALUES {values}
                        ON CONFLICT (user_id, start_ts, end_ts) DO UPDATE SET
                          stage=EXCLUDED.stage, source=EXCLUDED.source, device_id=EXCLUDED.device_id, updated_at=EXCLUDED.updated_at
                        """
                    ).format(values=sql.SQL(_values_clause(7, len(sleep_rows)))),
                    _flatten(sleep_rows),
                )

            if cursor_bumps:
                bump_rows = [(user_id, stream, ts, now) for stream, ts in cursor_bumps.items()]
                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO user_stream_cursors(user_id, stream_type, last_ts_ingested, updated_at)
                        VALUES {values}
                        ON CONFLICT (user_id, stream_type) DO UPDATE SET
                          last_ts_ingested = GREATEST(user_stream_cursors.last_ts_ingested, EXCLUDED.last_ts_ingested),
                          updated_at       = EXCLUDED.updated_at
                        """
                    ).format(values=sql.SQL(_values_clause(4, len(bump_rows)))),
                    _flatten(bump_rows),
                )

        return touched

    async def upsert_metrics(self, user_id: str, rows, now: int = None) -> None:
        import json
        if not rows:
            return
        from ..constants import ALLOWED_METRICS

        for r in rows:
            if r["metric"] not in ALLOWED_METRICS:
                raise ValueError(f"Invalid or disallowed metric name: {r['metric']}")

        # Group by metric so each column gets one multi-row upsert. Within a
        # single INSERT, ON CONFLICT can't target the same (user_id, date)
        # twice, so dedupe same-day rows for a metric keeping the last one
        # (matching what sequential execute-per-row would leave behind).
        by_metric: Dict[str, Dict[Any, Dict[str, Any]]] = defaultdict(dict)
        for r in rows:
            by_metric[r["metric"]][r["dateYYYYMMDD"]] = r

        async with self.conn.cursor() as cur:
            for metric, by_date in by_metric.items():
                is_json_metric = metric in {"glucose_high", "glucose_low"}
                metric_rows = list(by_date.values())
                if is_json_metric:
                    values = tuple(
                        v
                        for r in metric_rows
                        for v in (user_id, r["dateYYYYMMDD"], json.dumps(r["value"]), r["version"], r["updatedAt"])
                    )
                    values_sql = sql.SQL(",").join(
                        sql.SQL("(%s, %s, %s::jsonb, %s, %s)") for _ in metric_rows
                    )
                else:
                    values = _flatten(
                        [(user_id, r["dateYYYYMMDD"], r["value"], r["version"], r["updatedAt"]) for r in metric_rows]
                    )
                    values_sql = sql.SQL(_values_clause(5, len(metric_rows)))

                await cur.execute(
                    sql.SQL(
                        """
                        INSERT INTO daily_metrics (user_id, date_yyyymmdd, {metric}, version, updated_at)
                        VALUES {values}
                        ON CONFLICT (user_id, date_yyyymmdd) DO UPDATE SET
                            {metric}=EXCLUDED.{metric}, version=EXCLUDED.version, updated_at=EXCLUDED.updated_at
                        """
                    ).format(metric=sql.Identifier(metric), values=values_sql),
                    values,
                )
