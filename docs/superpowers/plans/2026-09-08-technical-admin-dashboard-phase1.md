# Technical Admin Dashboard Phase 1 (Visibility) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the technical_admin System Status dashboard with real visibility into Cognito, food_worker's credentials, TURN config, cron job run history, and the audit log — all read-only for this phase (nothing here makes a new value admin-editable; that's Phase 2, out of scope).

**Architecture:** Follow the exact patterns already established in this codebase this session: a `check_*` function per signal in `fastapi-backend/src/services/health_check_service.py`, folded into the existing `GET /v1/admin/system-status` route; a new append-write-then-read repository/table pair (mirroring `audit_log`) for cron run history; a new read method on `AuditLogRepository` plus a new `require_technical_admin`-gated route for the audit log viewer; a new frontend card type in `SystemStatusDashboard.tsx` for the additions, and a new `AuditLogViewer.tsx` component alongside `SettingsManagement.tsx`.

**Tech Stack:** FastAPI + psycopg (async) + Postgres, pytest + pytest-asyncio + httpx (backend tests), React + TypeScript + Vite (frontend), existing `apiFetch`/`ApiCallError` client wrapper.

**Spec:** This plan's Context section below (no separate spec doc — the conversation with the user is the spec).

## Global Constraints

- Every new backend admin route must use `Depends(require_technical_admin)` (from `fastapi-backend/src/routes/deps.py`) — no new public/unauthenticated surface.
- No secret value (API key, password, credential) may ever be returned in a GET response body — only presence/status, never the raw value. This matches the existing rule enforced in `google_credentials_admin.py`.
- New Postgres tables follow the existing migration convention: numbered `NNN_description.sql` in `fastapi-backend/migrations/`, header comment explaining purpose, `CREATE TABLE IF NOT EXISTS`, ends with "Idempotent: safe to run more than once." (see `024_app_settings.sql`, `026_google_credentials.sql`).
- All new backend checks/functions must degrade gracefully — a check that errors (missing table, network failure, timeout) returns `{"status": "down", "message": "..."}`, never raises and breaks the whole dashboard.
- Backend tests use the `mock_conn`/dependency-override patterns already established in `fastapi-backend/tests/conftest.py` and `fastapi-backend/tests/integration/test_google_credentials_admin_routes.py` — do not introduce a new testing convention.
- Frontend new components reuse `frontend/src/components/shared/primitives.tsx` (`StatCard`, `Pill`, `Icon`, `Button`) and the `.sm-*` CSS classes from `SettingsManagement.css` for visual consistency — no new design system.

---

## Context

This is Phase 1 of expanding the technical_admin system-status dashboard built earlier this session (`fastapi-backend/src/routes/system_status_admin.py`, `frontend/src/components/SystemStatusDashboard.tsx`). The user asked to add TURN server credentials and food_worker's Gemini/OpenAI keys to "everything a technical person needs to know" about this app. Research surfaced that:

- **TURN server config** lives only as Vite build-time env vars (`VITE_TURN_SERVER_URL`/`VITE_TURN_USERNAME`/`VITE_TURN_CREDENTIAL`, read in `frontend/src/services/webrtcService.ts:107-123`) — the backend has zero awareness of it today. Making this genuinely admin-editable at runtime (best practice: fetch ICE servers from an API at call-time rather than bake credentials into a public JS bundle) is a real architecture change, deferred to Phase 2.
- **food_worker's OpenAI/Gemini keys** live in food_worker's own `.env`/`config.py` (`/opt/healthsync/food_worker/config.py`), entirely separate from `fastapi-backend`'s `Settings`. Wiring food_worker to read from the same DB-backed encrypted-settings mechanism `fastapi-backend` uses is a real code change to food_worker's config loading, deferred to Phase 2.
- **Cognito** has config fields already editable via the existing settings screen, but **no health check at all** — a real gap, fixable now with a genuine live check (not just config-presence) by reusing `cognito_auth.py`'s existing `_fetch_jwks()` HTTP call.
- **Cron jobs** (`phase_evaluator.py`, `erasure_finalizer.py`) only log to stdout — there's no persisted record of whether last night's run succeeded, when it last ran, or how many records it touched. This is a real operational blind spot for a technical admin.
- **Audit log** (`audit_log` table, `AuditLogRepository`) is write-only — plenty of real actions get logged (settings changes, staff signups/logins, data erasure, Google credential rotations, medication changes) but there's no way to read them back through any UI.

This phase adds visibility for all of the above (Cognito live-check, food_worker/TURN config-presence, cron history, audit log viewer) without making TURN or food_worker keys editable — that stays Phase 2, decided by the user, because both require real architecture changes beyond this codebase's existing settings pattern.

---

## Task 1: Cognito live health check

**Files:**
- Modify: `fastapi-backend/src/services/health_check_service.py`
- Modify: `fastapi-backend/src/routes/system_status_admin.py`
- Test: `fastapi-backend/tests/unit/test_health_check_service.py`

**Interfaces:**
- Consumes: `settings.COGNITO_USER_POOL_ID`, `settings.cognito_jwks_url` (property, `fastapi-backend/src/settings.py:212-214`); `httpx.AsyncClient` (already a dependency, used the same way in `cognito_auth.py:32`).
- Produces: `async def check_cognito() -> CheckResult` in `health_check_service.py`, added to `deep_health_report()`'s `checks` dict under key `"cognito"`.

- [ ] **Step 1: Write the failing test**

Add to `fastapi-backend/tests/unit/test_health_check_service.py`:

```python
import httpx
from unittest.mock import AsyncMock, patch

from src.services.health_check_service import check_cognito


@pytest.mark.asyncio
async def test_check_cognito_ok_when_jwks_reachable():
    with patch("src.settings.settings.COGNITO_USER_POOL_ID", "us-east-1_abc123"), \
         patch("src.settings.settings.cognito_jwks_url", "https://example.com/.well-known/jwks.json", create=True):
        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.json.return_value = {"keys": [{"kid": "abc"}]}
        with patch("httpx.AsyncClient.get", new=AsyncMock(return_value=mock_response)):
            result = await check_cognito()

    assert result["status"] == "ok"
    assert "1 key" in result["message"] or "keys" in result["message"]


@pytest.mark.asyncio
async def test_check_cognito_degraded_when_not_configured():
    with patch("src.settings.settings.COGNITO_USER_POOL_ID", ""):
        result = await check_cognito()

    assert result["status"] == "degraded"
    assert "not configured" in result["message"]


@pytest.mark.asyncio
async def test_check_cognito_down_on_http_error():
    with patch("src.settings.settings.COGNITO_USER_POOL_ID", "us-east-1_abc123"):
        with patch("httpx.AsyncClient.get", new=AsyncMock(side_effect=httpx.ConnectError("refused"))):
            result = await check_cognito()

    assert result["status"] == "down"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_health_check_service.py -k cognito -v`
Expected: FAIL with `ImportError: cannot import name 'check_cognito'`

- [ ] **Step 3: Write minimal implementation**

In `fastapi-backend/src/services/health_check_service.py`, add near the other `check_*` functions (after `check_redis`):

```python
import httpx


async def check_cognito() -> CheckResult:
    """Live check: fetches Cognito's JWKS endpoint to confirm the pool/region are real and reachable —
    stronger than a config-presence check since a wrong pool id or region will fail here."""
    if not settings.COGNITO_USER_POOL_ID:
        return {"status": "degraded", "message": "Cognito not configured"}
    async with httpx.AsyncClient(timeout=CONNECT_TIMEOUT_SECONDS) as client:
        response = await client.get(settings.cognito_jwks_url)
        response.raise_for_status()
        keys = response.json().get("keys", [])
    return {"status": "ok", "message": f"Cognito JWKS reachable ({len(keys)} keys)"}
```

Note: this function does not need its own try/except for the "down" case — `deep_health_report()` already wraps every check in `_timed_check()`, which catches any exception (including `httpx.ConnectError`, `HTTPStatusError`, JSON decode errors) and converts it to `{"status": "down", "message": str(exc)}`. Check `_timed_check`'s signature (`health_check_service.py:23`) expects `Callable[[], Awaitable[CheckResult]]` — `check_cognito` matches this shape exactly like `check_database`/`check_redis` already do.

Then wire it into `deep_health_report()` (same file, inside the `checks` dict, alongside `"jwt_secret"`):

```python
"cognito": await _timed_check(check_cognito),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_health_check_service.py -k cognito -v`
Expected: PASS (3 tests)

Note: since `check_cognito` is now called through `_timed_check` inside `deep_health_report()`, also run the existing full-service tests to confirm no signature mismatch:
Run: `python -m pytest tests/unit/test_health_check_service.py tests/integration/test_system_status_admin_routes.py -v`
Expected: all PASS

- [ ] **Step 5: Commit**

```bash
git add fastapi-backend/src/services/health_check_service.py fastapi-backend/tests/unit/test_health_check_service.py
git commit -m "feat: add live Cognito health check (JWKS reachability)"
```

---

## Task 2: Cron job run-history table + persistence

**Files:**
- Create: `fastapi-backend/migrations/027_cron_run_history.sql`
- Create: `fastapi-backend/src/repositories/cron_run_history_repo.py`
- Modify: `fastapi-backend/src/cron/phase_evaluator.py`
- Modify: `fastapi-backend/src/cron/erasure_finalizer.py`
- Modify: `fastapi-backend/src/repositories/__init__.py`
- Test: `fastapi-backend/tests/unit/test_cron_run_history_repo.py`

**Interfaces:**
- Produces: `CronRunHistoryRepository` class with `async def record_run(job_id: str, started_at: datetime, finished_at: datetime, status: str, details: dict | None = None, conn: AsyncConnection = None) -> None` and `async def get_latest(job_id: str, conn: AsyncConnection) -> dict | None`. This repo is consumed by Task 3 (the route) and by the two cron functions modified here.
- Consumes: `psycopg.AsyncConnection`, `get_pool()` from `fastapi-backend/src/db.py` (already imported in both cron files via `from ..db import get_pool`, see `phase_evaluator.py:24`, `erasure_finalizer.py:93`).

- [ ] **Step 1: Write the migration**

Create `fastapi-backend/migrations/027_cron_run_history.sql`:

```sql
-- Persisted run history for the nightly APScheduler cron jobs
-- (src/cron/phase_evaluator.py, src/cron/erasure_finalizer.py). Previously
-- these only logged to stdout via the logging module — a technical_admin
-- had no way to see whether last night's run succeeded, when it last ran,
-- or how many records it touched, without grepping server logs. One row
-- per run, keyed by (job_id, started_at) so history accumulates rather
-- than being overwritten — the system-status dashboard reads only the
-- most recent row per job_id.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS cron_run_history (
    id            bigserial PRIMARY KEY,
    job_id        text NOT NULL,
    started_at    timestamptz NOT NULL,
    finished_at   timestamptz NOT NULL,
    status        text NOT NULL,      -- 'success' | 'failed'
    details       jsonb,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cron_run_history_job_started
    ON cron_run_history (job_id, started_at DESC);
```

- [ ] **Step 2: Apply the migration to the dev DB**

Run: `PGPASSWORD=ChangeMeNow2024 psql -h localhost -p 5433 -U healthsync_user -d healthsync -f fastapi-backend/migrations/027_cron_run_history.sql`
Expected: `CREATE TABLE` then `CREATE INDEX`

- [ ] **Step 3: Write the failing test for the repository**

Create `fastapi-backend/tests/unit/test_cron_run_history_repo.py`:

```python
from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.repositories.cron_run_history_repo import CronRunHistoryRepository


@pytest.fixture
def mock_conn():
    conn = AsyncMock()
    cur = AsyncMock()
    cur.fetchone = AsyncMock(return_value=None)
    cur.execute = AsyncMock()
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=cur)
    return conn, cur


@pytest.mark.asyncio
async def test_record_run_inserts_row(mock_conn):
    conn, cur = mock_conn
    repo = CronRunHistoryRepository(conn)
    started = datetime(2026, 9, 8, 2, 0, tzinfo=timezone.utc)
    finished = datetime(2026, 9, 8, 2, 5, tzinfo=timezone.utc)

    await repo.record_run("nightly_phase_evaluation", started, finished, "success", {"success": 10, "failed": 0})

    cur.execute.assert_called_once()
    args = cur.execute.call_args.args
    params = args[1]
    assert params[0] == "nightly_phase_evaluation"
    assert params[3] == "success"


@pytest.mark.asyncio
async def test_get_latest_returns_none_when_no_rows(mock_conn):
    conn, cur = mock_conn
    repo = CronRunHistoryRepository(conn)
    cur.fetchone = AsyncMock(return_value=None)

    result = await repo.get_latest("nightly_phase_evaluation")

    assert result is None


@pytest.mark.asyncio
async def test_get_latest_returns_row(mock_conn):
    conn, cur = mock_conn
    repo = CronRunHistoryRepository(conn)
    cur.fetchone = AsyncMock(return_value={
        "job_id": "nightly_phase_evaluation", "status": "success",
        "started_at": datetime(2026, 9, 8, 2, 0, tzinfo=timezone.utc),
        "finished_at": datetime(2026, 9, 8, 2, 5, tzinfo=timezone.utc),
        "details": {"success": 10, "failed": 0},
    })

    result = await repo.get_latest("nightly_phase_evaluation")

    assert result["status"] == "success"
```

- [ ] **Step 4: Run test to verify it fails**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_cron_run_history_repo.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'src.repositories.cron_run_history_repo'`

- [ ] **Step 5: Write the repository**

Create `fastapi-backend/src/repositories/cron_run_history_repo.py`:

```python
from __future__ import annotations

import json
from datetime import datetime

import psycopg.rows

from .base import BaseRepository


class CronRunHistoryRepository(BaseRepository):

    async def record_run(
        self,
        job_id: str,
        started_at: datetime,
        finished_at: datetime,
        status: str,
        details: dict | None = None,
    ) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO cron_run_history (job_id, started_at, finished_at, status, details)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (job_id, started_at, finished_at, status, json.dumps(details) if details else None),
            )

    async def get_latest(self, job_id: str) -> dict | None:
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                """
                SELECT job_id, started_at, finished_at, status, details
                FROM cron_run_history
                WHERE job_id = %s
                ORDER BY started_at DESC
                LIMIT 1
                """,
                (job_id,),
            )
            return await cur.fetchone()
```

- [ ] **Step 6: Register in `repositories/__init__.py`**

In `fastapi-backend/src/repositories/__init__.py`, add:

```python
from .cron_run_history_repo import CronRunHistoryRepository
```

and add `"CronRunHistoryRepository"` to the `__all__` list.

- [ ] **Step 7: Run test to verify it passes**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_cron_run_history_repo.py -v`
Expected: PASS (3 tests)

- [ ] **Step 8: Wire persistence into the two cron functions**

In `fastapi-backend/src/cron/phase_evaluator.py`, modify `run_nightly_phase_evaluation` (currently lines 22-53) to record its run. Replace the full function body with:

```python
async def run_nightly_phase_evaluation() -> None:
    """Evaluate all enrolled patients. Called by scheduler at 02:00 UTC."""
    from datetime import datetime, timezone
    from ..db import get_pool  # lazy import to avoid circular dependency
    from ..repositories.cron_run_history_repo import CronRunHistoryRepository

    pool = get_pool()
    engine = PhaseEngineService()
    started_at = datetime.now(timezone.utc)

    async with pool.connection() as conn:
        user_ids = await PhaseRepository.get_all_active_patients(conn)

    logger.info("Phase evaluator starting — %d patients to evaluate", len(user_ids))

    success, failed = 0, 0
    for uid in user_ids:
        try:
            # Each patient gets its own connection+transaction so failures are isolated
            async with pool.connection() as conn:
                async with conn.transaction():
                    result = await engine.evaluate_patient(conn, uid)
            if result:
                logger.debug(
                    "user=%s phase=%s status=%s score=%s",
                    uid, result.get("phase"), result.get("status"), result.get("score"),
                )
            success += 1
        except Exception:
            failed += 1
            logger.exception("Phase eval failed for user=%s", uid)

    logger.info(
        "Phase evaluator complete — success=%d failed=%d total=%d",
        success, failed, len(user_ids),
    )

    finished_at = datetime.now(timezone.utc)
    try:
        async with pool.connection() as conn:
            await CronRunHistoryRepository(conn).record_run(
                "nightly_phase_evaluation", started_at, finished_at,
                status="failed" if failed > 0 and success == 0 else "success",
                details={"success": success, "failed": failed, "total": len(user_ids)},
            )
    except Exception:
        logger.exception("Failed to record cron run history for nightly_phase_evaluation")
```

In `fastapi-backend/src/cron/erasure_finalizer.py`, modify `run_nightly_erasure_finalization` (currently lines 90-117) the same way. Replace the full function body with:

```python
async def run_nightly_erasure_finalization() -> None:
    """Finalize erasure for every account whose grace period has elapsed. Called by the
    scheduler at 03:00 UTC (an hour after the phase evaluator, to avoid overlap)."""
    from datetime import datetime, timezone
    from ..db import get_pool
    from ..repositories.cron_run_history_repo import CronRunHistoryRepository

    pool = get_pool()
    started_at = datetime.now(timezone.utc)

    async with pool.connection() as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id FROM users
                WHERE pending_erasure_at IS NOT NULL
                AND pending_erasure_at <= NOW() - (%s || ' days')::interval
                """,
                (ERASURE_GRACE_PERIOD_DAYS,),
            )
            user_ids = [row["id"] for row in await cur.fetchall()]

    success, failed = 0, 0
    if not user_ids:
        logger.info("Erasure finalizer: no accounts past grace period")
    else:
        logger.info("Erasure finalizer starting — %d account(s) past grace period", len(user_ids))
        for uid in user_ids:
            try:
                await finalize_erasure_for_user(uid)
                success += 1
            except Exception:
                failed += 1
                logger.exception("Erasure finalization failed for user=%s", uid)

    finished_at = datetime.now(timezone.utc)
    try:
        async with pool.connection() as conn:
            await CronRunHistoryRepository(conn).record_run(
                "nightly_erasure_finalization", started_at, finished_at,
                status="failed" if failed > 0 and success == 0 else "success",
                details={"success": success, "failed": failed, "total": len(user_ids)},
            )
    except Exception:
        logger.exception("Failed to record cron run history for nightly_erasure_finalization")
```

- [ ] **Step 9: Verify no regressions in existing cron-related tests**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest -k "phase_evaluator or erasure" -v`
Expected: PASS (or no tests collected if none exist yet for these modules — either is fine, just confirm no failures)

- [ ] **Step 10: Commit**

```bash
git add fastapi-backend/migrations/027_cron_run_history.sql fastapi-backend/src/repositories/cron_run_history_repo.py fastapi-backend/src/repositories/__init__.py fastapi-backend/src/cron/phase_evaluator.py fastapi-backend/src/cron/erasure_finalizer.py fastapi-backend/tests/unit/test_cron_run_history_repo.py
git commit -m "feat: persist cron job run history (success/failure, counts, timestamps)"
```

---

## Task 3: Fold cron history + food_worker + TURN presence into the system-status route

**Files:**
- Modify: `fastapi-backend/src/services/health_check_service.py`
- Modify: `fastapi-backend/src/routes/system_status_admin.py`
- Test: `fastapi-backend/tests/unit/test_health_check_service.py`
- Test: `fastapi-backend/tests/integration/test_system_status_admin_routes.py`

**Interfaces:**
- Consumes: `CronRunHistoryRepository.get_latest(job_id)` from Task 2; `request.app.state.pool` (already used, see `system_status_admin.py`); env var reads for food_worker's `.env` and frontend's `.env` (read-only, via `python-dotenv` or manual parsing — see Step 3 below for exact approach).
- Produces: `check_cron_job(latest_run: dict | None) -> CheckResult` and `check_food_worker_config() -> CheckResult` and `check_turn_config() -> CheckResult` in `health_check_service.py`; two new entries (`cron_phase_evaluation`, `cron_erasure_finalization`) plus `food_worker` and `turn_server` keys in the system-status route's response.

- [ ] **Step 1: Write the failing tests**

Add to `fastapi-backend/tests/unit/test_health_check_service.py`:

```python
from datetime import datetime, timedelta, timezone

from src.services.health_check_service import check_cron_job, check_food_worker_config, check_turn_config


def test_check_cron_job_ok_when_recent_success():
    now = datetime.now(timezone.utc)
    latest = {
        "status": "success", "started_at": now - timedelta(hours=6),
        "finished_at": now - timedelta(hours=6) + timedelta(minutes=5),
        "details": {"success": 10, "failed": 0, "total": 10},
    }
    result = check_cron_job(latest, max_age_hours=30)
    assert result["status"] == "ok"


def test_check_cron_job_down_when_last_run_failed():
    now = datetime.now(timezone.utc)
    latest = {
        "status": "failed", "started_at": now - timedelta(hours=6),
        "finished_at": now - timedelta(hours=6) + timedelta(minutes=1),
        "details": {"success": 0, "failed": 10, "total": 10},
    }
    result = check_cron_job(latest, max_age_hours=30)
    assert result["status"] == "down"


def test_check_cron_job_degraded_when_stale():
    now = datetime.now(timezone.utc)
    latest = {
        "status": "success", "started_at": now - timedelta(hours=48),
        "finished_at": now - timedelta(hours=48) + timedelta(minutes=5),
        "details": {},
    }
    result = check_cron_job(latest, max_age_hours=30)
    assert result["status"] == "degraded"


def test_check_cron_job_degraded_when_never_run():
    result = check_cron_job(None, max_age_hours=30)
    assert result["status"] == "degraded"
    assert "never" in result["message"].lower()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_health_check_service.py -k check_cron_job -v`
Expected: FAIL with `ImportError`

- [ ] **Step 3: Write `check_cron_job`**

In `fastapi-backend/src/services/health_check_service.py`, add:

```python
def check_cron_job(latest_run: dict | None, max_age_hours: int = 30) -> CheckResult:
    """Evaluates a cron job's health from its most recent recorded run (see
    CronRunHistoryRepository.get_latest). max_age_hours=30 gives the 02:00/03:00 UTC
    daily jobs a 6-hour grace window past their expected 24h cadence before flagging staleness."""
    if latest_run is None:
        return {"status": "degraded", "message": "job has never run"}
    if latest_run["status"] != "success":
        return {
            "status": "down",
            "message": f"last run failed at {latest_run['started_at'].isoformat()}",
            "details": latest_run.get("details") or {},
        }
    age = datetime.now(timezone.utc) - latest_run["finished_at"]
    if age > timedelta(hours=max_age_hours):
        return {
            "status": "degraded",
            "message": f"last successful run was {age.days}d {age.seconds // 3600}h ago (expected within {max_age_hours}h)",
            "details": latest_run.get("details") or {},
        }
    return {
        "status": "ok",
        "message": f"last run succeeded at {latest_run['finished_at'].isoformat()}",
        "details": latest_run.get("details") or {},
    }
```

Add `from datetime import timedelta` to the existing `from datetime import datetime, timezone` import at the top of the file if not already present (check current import line first — it currently reads `from datetime import datetime, timezone` per the file read earlier this session).

- [ ] **Step 4: Write `check_food_worker_config` and `check_turn_config`**

Still in `health_check_service.py`, add:

```python
import os
from pathlib import Path


def _read_env_file(path: Path) -> dict[str, str]:
    """Minimal .env parser for read-only presence checks — does not use python-dotenv's
    process-wide load_dotenv() since we must not mutate this process's os.environ with
    another service's variables. Returns {} if the file doesn't exist."""
    if not path.exists():
        return {}
    values: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


def check_food_worker_config() -> CheckResult:
    """food_worker (/opt/healthsync/food_worker) is a separate service with its own .env —
    not part of fastapi-backend's Settings. This is presence-only, matching the existing
    OpenAI/Gemini/Razorpay checks above, since food_worker's keys aren't wired into this
    process's config (see Phase 2 for making them admin-editable)."""
    env_path = Path(__file__).resolve().parents[3] / "food_worker" / ".env"
    values = _read_env_file(env_path)
    missing = [k for k in ("OPENAI_API_KEY", "GEMINI_API_KEY") if not values.get(k)]
    if not env_path.exists():
        return {"status": "degraded", "message": "food_worker/.env not found"}
    if missing:
        return {"status": "degraded", "message": f"food_worker missing: {', '.join(missing)}"}
    return {"status": "ok", "message": "food_worker OpenAI/Gemini keys configured"}


def check_turn_config() -> CheckResult:
    """TURN server credentials are Vite build-time env vars in frontend/.env, not part of
    fastapi-backend's Settings — presence-only check (see Phase 2 for making this a
    runtime-fetched, admin-editable value instead of a baked-in build value)."""
    env_path = Path(__file__).resolve().parents[3] / "frontend" / ".env"
    values = _read_env_file(env_path)
    missing = [k for k in ("VITE_TURN_SERVER_URL", "VITE_TURN_USERNAME", "VITE_TURN_CREDENTIAL") if not values.get(k)]
    if not env_path.exists():
        return {"status": "degraded", "message": "frontend/.env not found"}
    if missing:
        return {
            "status": "degraded",
            "message": f"TURN config missing: {', '.join(missing)} (falls back to public relay)",
        }
    return {"status": "ok", "message": "TURN server configured"}
```

Verify the `parents[3]` path math before running: `health_check_service.py` lives at `fastapi-backend/src/services/health_check_service.py`, so `Path(__file__).resolve()` is `.../opt/healthsync/fastapi-backend/src/services/health_check_service.py`; `.parents[0]` = `services/`, `.parents[1]` = `src/`, `.parents[2]` = `fastapi-backend/`, `.parents[3]` = `/opt/healthsync/` (the repo root, sibling to both `food_worker/` and `frontend/`). Confirm this resolves correctly in Step 6 below rather than trusting the arithmetic blindly.

- [ ] **Step 5: Wire the two new repo-backed checks into the route**

In `fastapi-backend/src/routes/system_status_admin.py`, modify `get_system_status` to also read cron history and add the food_worker/TURN checks:

```python
from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from ..constants import api_path
from ..repositories.cron_run_history_repo import CronRunHistoryRepository
from ..services.health_check_service import (
    check_cron_job,
    check_food_worker_config,
    check_pool_stats,
    check_scheduler,
    check_turn_config,
    deep_health_report,
    overall_status,
)
from .deps import require_technical_admin

router = APIRouter(prefix=api_path("admin/system-status"), tags=["system-status-admin"])


@router.get("")
async def get_system_status(
    request: Request,
    token_data: dict = Depends(require_technical_admin),
):
    report = await deep_health_report()
    checks = report["checks"]
    checks["connection_pool"] = check_pool_stats(request.app.state.pool)
    checks["scheduler"] = check_scheduler(getattr(request.app.state, "scheduler", None))
    checks["food_worker"] = check_food_worker_config()
    checks["turn_server"] = check_turn_config()

    async with request.app.state.pool.connection() as conn:
        history_repo = CronRunHistoryRepository(conn)
        latest_phase = await history_repo.get_latest("nightly_phase_evaluation")
        latest_erasure = await history_repo.get_latest("nightly_erasure_finalization")
    checks["cron_phase_evaluation"] = check_cron_job(latest_phase)
    checks["cron_erasure_finalization"] = check_cron_job(latest_erasure)

    report["status"] = overall_status(
        checks,
        required=("database", "redis", "jwt_secret", "connection_pool", "scheduler"),
    )
    return report
```

Note: `cron_phase_evaluation`/`cron_erasure_finalization`/`food_worker`/`turn_server` are intentionally **not** in the `required` tuple passed to `overall_status` — a stale/never-run cron job or an unconfigured food_worker/TURN setup should show as `degraded` in its own card without dragging the entire dashboard's top-level status to `down` (matching how `s3`/`smtp`/`razorpay` etc. already behave as non-required checks today).

- [ ] **Step 6: Run test to verify it passes, and sanity-check the path math**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_health_check_service.py -v`
Expected: PASS (all cases, including the 4 new `check_cron_job` tests)

Then sanity-check the `parents[3]` path resolution directly:
Run: `cd fastapi-backend && source venv/bin/activate && python -c "from pathlib import Path; import src.services.health_check_service as m; print(Path(m.__file__).resolve().parents[3])"`
Expected output: `/opt/healthsync`

- [ ] **Step 7: Update the existing route integration test**

In `fastapi-backend/tests/integration/test_system_status_admin_routes.py`, the existing `status_client` fixture calls `create_app()` and sets `app.state.pool`/`app.state.scheduler` with `MagicMock()`. Since the route now also does `async with request.app.state.pool.connection() as conn:`, the mock pool needs `.connection()` to work as an async context manager. Update `_fake_pool()`:

```python
def _fake_pool():
    pool = MagicMock()
    pool.get_stats.return_value = {"pool_size": 5, "pool_available": 5}
    conn = AsyncMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool.connection = MagicMock(return_value=ctx)
    return pool
```

And patch `CronRunHistoryRepository` in the `status_client` fixture so it doesn't try to run real SQL against the mock connection — add to the existing `with patch(...)` block:

```python
    with patch(
        "src.routes.system_status_admin.deep_health_report",
        new=AsyncMock(return_value={...}),  # unchanged from existing fixture
    ), patch(
        "src.routes.system_status_admin.CronRunHistoryRepository",
    ) as mock_repo_cls:
        mock_repo = AsyncMock()
        mock_repo.get_latest = AsyncMock(return_value=None)
        mock_repo_cls.return_value = mock_repo
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            yield client
```

Add one new test to the same file:

```python
@pytest.mark.asyncio
async def test_system_status_includes_food_worker_turn_and_cron_checks(status_client):
    resp = await status_client.get("/v1/admin/system-status")

    assert resp.status_code == 200
    body = resp.json()
    assert "food_worker" in body["checks"]
    assert "turn_server" in body["checks"]
    assert "cron_phase_evaluation" in body["checks"]
    assert "cron_erasure_finalization" in body["checks"]
    assert body["checks"]["cron_phase_evaluation"]["status"] == "degraded"  # never run (mocked None)
```

- [ ] **Step 8: Run the full test file to verify it passes**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/integration/test_system_status_admin_routes.py -v`
Expected: PASS (all tests, including the new one)

- [ ] **Step 9: Commit**

```bash
git add fastapi-backend/src/services/health_check_service.py fastapi-backend/src/routes/system_status_admin.py fastapi-backend/tests/unit/test_health_check_service.py fastapi-backend/tests/integration/test_system_status_admin_routes.py
git commit -m "feat: surface cron history, food_worker, and TURN config status on system-status route"
```

---

## Task 4: Audit log read endpoint

**Files:**
- Modify: `fastapi-backend/src/repositories/audit_log_repo.py`
- Create: `fastapi-backend/src/routes/audit_log_admin.py`
- Modify: `fastapi-backend/src/routes/api.py`
- Create: `fastapi-backend/src/schemas/audit_log.py`
- Test: `fastapi-backend/tests/unit/test_audit_log_repo.py`
- Test: `fastapi-backend/tests/integration/test_audit_log_admin_routes.py`

**Interfaces:**
- Produces: `AuditLogRepository.list_recent(limit: int, offset: int, action: str | None = None) -> list[dict]` and `AuditLogRepository.count(action: str | None = None) -> int`; `GET /v1/admin/audit-log?limit=&offset=&action=` returning `{"entries": [...], "total": int}`.

- [ ] **Step 1: Write the failing test for the repository read methods**

Create `fastapi-backend/tests/unit/test_audit_log_repo.py`:

```python
from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.repositories.audit_log_repo import AuditLogRepository


@pytest.fixture
def mock_conn():
    conn = AsyncMock()
    cur = AsyncMock()
    cur.fetchall = AsyncMock(return_value=[])
    cur.fetchone = AsyncMock(return_value={"count": 0})
    cur.execute = AsyncMock()
    cur.__aenter__ = AsyncMock(return_value=cur)
    cur.__aexit__ = AsyncMock(return_value=False)
    conn.cursor = MagicMock(return_value=cur)
    return conn, cur


@pytest.mark.asyncio
async def test_list_recent_returns_rows(mock_conn):
    conn, cur = mock_conn
    cur.fetchall = AsyncMock(return_value=[
        {
            "id": 1, "occurred_at": datetime(2026, 9, 8, tzinfo=timezone.utc),
            "actor": "staff:1:technical_admin", "action": "settings.updated",
            "resource_type": "app_settings", "resource_id": "COMPANY_NAME",
            "metadata": {"old_value": "A", "new_value": "B"}, "ip_address": None,
        }
    ])
    repo = AuditLogRepository()

    entries = await repo.list_recent(conn, limit=50, offset=0)

    assert len(entries) == 1
    assert entries[0]["action"] == "settings.updated"


@pytest.mark.asyncio
async def test_list_recent_filters_by_action(mock_conn):
    conn, cur = mock_conn
    repo = AuditLogRepository()

    await repo.list_recent(conn, limit=50, offset=0, action="settings.updated")

    args = cur.execute.call_args.args
    assert "action = %s" in args[0]
    assert args[1] == ("settings.updated", 50, 0)


@pytest.mark.asyncio
async def test_count_returns_int(mock_conn):
    conn, cur = mock_conn
    cur.fetchone = AsyncMock(return_value={"count": 42})
    repo = AuditLogRepository()

    total = await repo.count(conn)

    assert total == 42
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_audit_log_repo.py -v`
Expected: FAIL with `AttributeError: 'AuditLogRepository' object has no attribute 'list_recent'`

- [ ] **Step 3: Read the existing repository first**

Before editing, read `fastapi-backend/src/repositories/audit_log_repo.py` in full — it currently has only `record()` and deliberately does NOT take a connection via `__init__` (it opens its own pool connection per call, per the docstring rationale about audit entries surviving request rollbacks). The new read methods should follow the same shape: take `conn` as a parameter (an already-open connection, since reads don't need the same rollback-survival guarantee writes do — the route will inject a normal request-scoped `Depends(get_db)` connection).

- [ ] **Step 4: Add the read methods**

In `fastapi-backend/src/repositories/audit_log_repo.py`, add two new methods to the `AuditLogRepository` class:

```python
    async def list_recent(
        self, conn, limit: int = 50, offset: int = 0, action: str | None = None,
    ) -> list[dict]:
        import psycopg.rows

        where = "WHERE action = %s" if action else ""
        params = (action, limit, offset) if action else (limit, offset)
        async with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                SELECT id, occurred_at, actor, action, resource_type, resource_id, metadata, ip_address
                FROM audit_log
                {where}
                ORDER BY occurred_at DESC
                LIMIT %s OFFSET %s
                """,
                params,
            )
            return await cur.fetchall()

    async def count(self, conn, action: str | None = None) -> int:
        import psycopg.rows

        where = "WHERE action = %s" if action else ""
        params = (action,) if action else ()
        async with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(f"SELECT count(*) AS count FROM audit_log {where}", params)
            row = await cur.fetchone()
            return row["count"]
```

Note the f-string `where`/`params` pattern here is safe from SQL injection: `where` only ever takes one of two hardcoded literal strings (`""` or `"WHERE action = %s"`), never user input — the actual `action` value always flows through a parameterized `%s` placeholder, never string-interpolated directly. Same pattern already used in `appointment_repo.list_by_doctor` (`fastapi-backend/src/appointments/repositories/appointment_repo.py`) and `AppSettingsRepository`.

- [ ] **Step 5: Run test to verify it passes**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/unit/test_audit_log_repo.py -v`
Expected: PASS (3 tests)

- [ ] **Step 6: Write the schema**

Create `fastapi-backend/src/schemas/audit_log.py`:

```python
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel


class AuditLogEntry(BaseModel):
    id: int
    occurred_at: datetime
    actor: str
    action: str
    resource_type: Optional[str] = None
    resource_id: Optional[str] = None
    metadata: Optional[dict[str, Any]] = None
    ip_address: Optional[str] = None


class AuditLogListResponse(BaseModel):
    entries: list[AuditLogEntry]
    total: int
```

- [ ] **Step 7: Write the failing route test**

Create `fastapi-backend/tests/integration/test_audit_log_admin_routes.py`:

```python
from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from src.app import create_app
from src.auth import require_staff
from src.db import get_db


@pytest.fixture
async def audit_client():
    app = create_app()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "technical_admin"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client

    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_list_audit_log_returns_entries(audit_client, monkeypatch):
    from src.repositories.audit_log_repo import AuditLogRepository

    async def fake_list_recent(self, conn, limit=50, offset=0, action=None):
        return [{
            "id": 1, "occurred_at": datetime(2026, 9, 8, tzinfo=timezone.utc),
            "actor": "staff:1:technical_admin", "action": "settings.updated",
            "resource_type": "app_settings", "resource_id": "COMPANY_NAME",
            "metadata": {"old_value": "A", "new_value": "B"}, "ip_address": None,
        }]

    async def fake_count(self, conn, action=None):
        return 1

    monkeypatch.setattr(AuditLogRepository, "list_recent", fake_list_recent)
    monkeypatch.setattr(AuditLogRepository, "count", fake_count)

    resp = await audit_client.get("/v1/admin/audit-log")

    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    assert body["entries"][0]["action"] == "settings.updated"


@pytest.mark.asyncio
async def test_audit_log_forbidden_for_non_technical_admin():
    app = create_app()

    async def _override_get_db():
        yield AsyncMock()

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_staff] = lambda: {"sub": "1", "role": "doctor"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/v1/admin/audit-log")

    assert resp.status_code == 403
    app.dependency_overrides.clear()
```

- [ ] **Step 8: Run test to verify it fails**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/integration/test_audit_log_admin_routes.py -v`
Expected: FAIL with 404 (route doesn't exist yet)

- [ ] **Step 9: Write the route**

Create `fastapi-backend/src/routes/audit_log_admin.py`:

```python
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from psycopg import AsyncConnection

from ..constants import api_path
from ..db import get_db
from ..repositories import AuditLogRepository
from ..schemas.audit_log import AuditLogListResponse
from .deps import require_technical_admin

router = APIRouter(prefix=api_path("admin/audit-log"), tags=["audit-log-admin"])


@router.get("", response_model=AuditLogListResponse)
async def list_audit_log(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    action: Optional[str] = Query(None),
    token_data: dict = Depends(require_technical_admin),
    conn: AsyncConnection = Depends(get_db),
):
    repo = AuditLogRepository()
    entries = await repo.list_recent(conn, limit=limit, offset=offset, action=action)
    total = await repo.count(conn, action=action)
    return AuditLogListResponse(entries=entries, total=total)
```

- [ ] **Step 10: Register the router**

In `fastapi-backend/src/routes/api.py`, add the import alongside the other `_admin_router` imports:

```python
from .audit_log_admin import router as audit_log_admin_router
```

And register it alongside the other `include_router` calls:

```python
api_router.include_router(audit_log_admin_router)
```

- [ ] **Step 11: Run test to verify it passes**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest tests/integration/test_audit_log_admin_routes.py -v`
Expected: PASS (2 tests)

- [ ] **Step 12: Run the full backend suite to confirm no regressions**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest -W ignore --no-header --ignore=tests/test_smoke.py --ignore=tests/test_appointments_functional.py --ignore=tests/test_apis.py --ignore=tests/test_e2e_integration.py --ignore=tests/test_user_132.py -q`
Expected: same 5 pre-existing unrelated failures as before this plan (`test_data_export.py::test_staff_can_export_any_patients_data`, `test_health_ingest_auth.py::test_get_daily_metrics_staff_rejected`, `test_health_ingest_auth.py::test_get_daily_metrics_always_scoped_to_callers_own_id`, `test_nutrition_auth.py::test_get_meals_staff_rejected`, `test_nutrition_auth.py::test_get_meals_always_scoped_to_callers_own_id`), all new tests passing, total passed count increased by the new tests in this plan (18 new: 3 cognito + 4 cron-check + 1 route + 3 cron-repo + 3 audit-repo + 2 audit-route + 2 misc — verify actual count when run, this is an estimate for sanity-checking, not a hard assertion).

- [ ] **Step 13: Commit**

```bash
git add fastapi-backend/src/repositories/audit_log_repo.py fastapi-backend/src/routes/audit_log_admin.py fastapi-backend/src/routes/api.py fastapi-backend/src/schemas/audit_log.py fastapi-backend/tests/unit/test_audit_log_repo.py fastapi-backend/tests/integration/test_audit_log_admin_routes.py
git commit -m "feat: add read-only audit log admin endpoint"
```

---

## Task 5: Frontend — extend SystemStatusDashboard with new checks, add AuditLogViewer

**Files:**
- Modify: `frontend/src/components/SystemStatusDashboard.tsx`
- Create: `frontend/src/services/auditLogAdminService.ts`
- Create: `frontend/src/components/AuditLogViewer.tsx`
- Modify: `frontend/src/components/SettingsManagement.tsx`

**Interfaces:**
- Consumes: `GET /v1/admin/audit-log?limit=&offset=&action=` (Task 4) returning `{entries: AuditLogEntry[], total: number}`; new check keys `cognito`, `food_worker`, `turn_server`, `cron_phase_evaluation`, `cron_erasure_finalization` already flow through the existing `SystemStatusReport`/`SystemCheck` types in `frontend/src/services/systemStatusAdminService.ts` (no type changes needed there — `checks: Record<string, SystemCheck>` already accepts any key).
- Produces: `AuditLogViewer` React component, rendered as a new card/section inside `SettingsManagement.tsx`.

- [ ] **Step 1: Add the new check labels to `SystemStatusDashboard.tsx`**

In `frontend/src/components/SystemStatusDashboard.tsx`, extend `CHECK_LABELS` and `CHECK_ORDER`:

```typescript
const CHECK_LABELS: Record<string, string> = {
  database: 'Database',
  redis: 'Redis',
  connection_pool: 'Connection Pool',
  scheduler: 'Background Scheduler',
  cron_phase_evaluation: 'Nightly Phase Evaluation',
  cron_erasure_finalization: 'Nightly Erasure Finalization',
  jwt_secret: 'JWT Secret',
  cognito: 'Cognito (Patient Auth)',
  s3: 'S3 Storage',
  google_calendar: 'Google Calendar',
  turn_server: 'TURN Server (Video Calls)',
  food_worker: 'Food Worker (OpenAI/Gemini)',
  openai: 'OpenAI',
  gemini: 'Gemini',
  razorpay: 'Razorpay',
  smtp: 'SMTP / Email',
  revival_api: 'Revival365 API',
};

const CHECK_ORDER = [
  'database', 'redis', 'connection_pool', 'scheduler',
  'cron_phase_evaluation', 'cron_erasure_finalization',
  'jwt_secret', 'cognito', 'google_calendar', 'turn_server', 'food_worker',
  's3', 'smtp', 'razorpay', 'openai', 'gemini', 'revival_api',
];
```

No other change needed in this file — `CheckCard` already renders any check generically via its `status`/`message`/`details` fields, and `orderedChecks()` already falls back to appending any unlisted key.

- [ ] **Step 2: Verify visually (manual step, not a unit test)**

This step has no automated test — the existing `SystemStatusDashboard` component has no test file today (matching this codebase's convention of not writing frontend component tests; verified by absence of any `.test.tsx`/`.spec.tsx` files under `frontend/src/components/` for existing components like `DashboardStats.tsx`, `SettingsManagement.tsx`). Skip to Step 3; manual verification happens at the end of the plan.

- [ ] **Step 3: Write the audit log service**

Create `frontend/src/services/auditLogAdminService.ts`:

```typescript
import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export interface AuditLogEntry {
  id: number;
  occurred_at: string;
  actor: string;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
}

export interface AuditLogListResponse {
  entries: AuditLogEntry[];
  total: number;
}

export async function listAuditLog(limit = 50, offset = 0, action?: string): Promise<AuditLogListResponse> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (action) params.set('action', action);
  return apiFetch<AuditLogListResponse>(apiUrl(BACKEND_API_URL, `/admin/audit-log?${params.toString()}`));
}
```

- [ ] **Step 4: Write the AuditLogViewer component**

Create `frontend/src/components/AuditLogViewer.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { listAuditLog, AuditLogEntry } from '../services/auditLogAdminService';
import { ApiCallError } from '../services/apiClient';
import './SettingsManagement.css';

const PAGE_SIZE = 50;

function AuditLogViewer() {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset]);

  async function load(nextOffset: number) {
    setLoading(true);
    setError(null);
    try {
      const data = await listAuditLog(PAGE_SIZE, nextOffset);
      setEntries(data.entries);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load audit log');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="sm-section">
      <h2 className="sm-section-title">Audit Log</h2>
      {error && <div className="sm-error">{error}</div>}
      {loading ? (
        <div className="sm-loading">Loading audit log…</div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--r365-border)' }}>
                  <th style={{ padding: '8px 6px' }}>Time</th>
                  <th style={{ padding: '8px 6px' }}>Actor</th>
                  <th style={{ padding: '8px 6px' }}>Action</th>
                  <th style={{ padding: '8px 6px' }}>Resource</th>
                  <th style={{ padding: '8px 6px' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {entries.map(entry => (
                  <tr key={entry.id} style={{ borderBottom: '1px solid var(--r365-border-soft)' }}>
                    <td style={{ padding: '8px 6px', whiteSpace: 'nowrap' }}>{new Date(entry.occurred_at).toLocaleString()}</td>
                    <td style={{ padding: '8px 6px' }}>{entry.actor}</td>
                    <td style={{ padding: '8px 6px' }}>{entry.action}</td>
                    <td style={{ padding: '8px 6px' }}>
                      {entry.resource_type ? `${entry.resource_type}${entry.resource_id ? `:${entry.resource_id}` : ''}` : '—'}
                    </td>
                    <td style={{ padding: '8px 6px', fontFamily: 'monospace', fontSize: '0.72rem', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {entry.metadata ? JSON.stringify(entry.metadata) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: '0.8rem' }}>
            <button
              type="button"
              className="sm-save-btn"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <span>
              {total === 0 ? 'No entries' : `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}`}
            </span>
            <button
              type="button"
              className="sm-save-btn"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default AuditLogViewer;
```

- [ ] **Step 5: Wire AuditLogViewer into SettingsManagement.tsx**

In `frontend/src/components/SettingsManagement.tsx`, add the import:

```typescript
import AuditLogViewer from './AuditLogViewer';
```

And render it after `GoogleCredentialCard` (find the existing `<GoogleCredentialCard />` line added earlier this session and add directly after it):

```tsx
      <GoogleCredentialCard />
      <AuditLogViewer />
```

- [ ] **Step 6: Typecheck**

Run: `cd frontend && npx tsc --noEmit -p .`
Expected: no output (clean)

- [ ] **Step 7: Production build**

Run: `cd frontend && npm run build`
Expected: `✓ built in` with no errors (the existing chunk-size warning is pre-existing and expected, not a failure)

- [ ] **Step 8: Commit**

```bash
git add frontend/src/components/SystemStatusDashboard.tsx frontend/src/services/auditLogAdminService.ts frontend/src/components/AuditLogViewer.tsx frontend/src/components/SettingsManagement.tsx
git commit -m "feat: surface new health checks and audit log viewer in technical_admin UI"
```

---

## Task 6: Restore a "Status" nav item for technical_admin

**Context:** An earlier session restricted technical_admin's sidebar to only the "Settings" (`app-settings`) nav item. That change made `SystemStatusDashboard` (rendered on `activeNav === 'home'`) unreachable, since technical_admin's `navItems` array no longer includes a `home` entry and their `activeNav` now defaults to `'app-settings'` on login. This task gives technical_admin two nav items — Settings and Status — each a distinct page, rather than folding status into the settings screen.

**Files:**
- Modify: `frontend/src/components/PatientSelection.tsx`

**Interfaces:**
- Consumes: nothing new — reuses the existing `activeNav`/`navItems`/content-routing mechanism already in this file.
- Produces: nothing new — this task only changes which nav items render and which `activeNav` id maps to `SystemStatusDashboard`.

- [ ] **Step 1: Add a `status` nav item to the technical_admin-gated section**

In `frontend/src/components/PatientSelection.tsx`, find the existing technical_admin nav item block (added earlier this session):

```tsx
    ...(config.role === 'technical_admin' ? [{
      id: 'app-settings', label: 'Settings',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      ),
    }] : []),
```

Replace it with a two-item array (Status first, so it's the natural landing item):

```tsx
    ...(config.role === 'technical_admin' ? [{
      id: 'home', label: 'Status',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 3v18h18" />
          <path d="m19 9-5 5-4-4-3 3" />
        </svg>
      ),
    }, {
      id: 'app-settings', label: 'Settings',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      ),
    }] : []),
```

Note this uses `id: 'home'` (not a new id like `'status'`) deliberately — it reuses the existing `activeNav === 'home' && config.role === 'technical_admin'` content-routing branch already added earlier this session (which renders `SystemStatusDashboard`), so no changes are needed to the content-routing JSX at all, only to the nav item's `id`/`label`/`icon`.

- [ ] **Step 2: Revert the `activeNav` default back to `'home'` for technical_admin**

Find the line added earlier this session:

```tsx
  const [activeNav, setActiveNav] = useState(() => (config.role === 'technical_admin' ? 'app-settings' : 'home'));
```

Replace with:

```tsx
  const [activeNav, setActiveNav] = useState('home');
```

This restores the original unconditional default (all roles, including technical_admin, land on `'home'`) since `'home'` is now a real, reachable nav item for technical_admin again (Step 1 gives it the label "Status").

- [ ] **Step 3: Typecheck**

Run: `cd frontend && npx tsc --noEmit -p .`
Expected: no output (clean)

- [ ] **Step 4: Production build**

Run: `cd frontend && npm run build`
Expected: `✓ built in` with no errors

- [ ] **Step 5: Manual verification**

With the Vite dev server running (port 3000, HMR), log in as `techadmin@revival.com` / `TechAdmin123!`. Confirm:
- Sidebar shows exactly two items: "Status" and "Settings" (no Home/Patients/Alerts/Analytics/Team).
- Landing page after login is "Status", showing the `SystemStatusDashboard` cards.
- Clicking "Settings" shows the existing `SettingsManagement` screen (settings fields, Google credential card, audit log viewer from Task 5).
- Clicking back to "Status" re-renders `SystemStatusDashboard` correctly.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/PatientSelection.tsx
git commit -m "fix: restore a reachable Status nav item for technical_admin"
```

---

## Task 7: End-to-end manual verification

**Files:** none (verification only)

- [ ] **Step 1: Apply the migration to the dev DB** (if not already done in Task 2, confirm it's applied)

Run: `PGPASSWORD=ChangeMeNow2024 psql -h localhost -p 5433 -U healthsync_user -d healthsync -c "\d cron_run_history"`
Expected: table description showing `id`, `job_id`, `started_at`, `finished_at`, `status`, `details`, `created_at` columns

- [ ] **Step 2: Restart the dev backend** to pick up all code changes

Run: `pkill -f "uvicorn src.app:app --host 0.0.0.0 --port 8000"` then `cd fastapi-backend && source venv/bin/activate && nohup uvicorn src.app:app --host 0.0.0.0 --port 8000 --workers 4 --log-level info > /tmp/dev-server.log 2>&1 & disown`

Wait ~4 seconds, then: `curl -s http://localhost:8000/healthz`
Expected: `{"ok":true}`

- [ ] **Step 3: Log in as the technical_admin dev account and hit the new endpoints**

```bash
TOKEN=$(curl -s -X POST http://localhost:8000/v1/staff/login -H "Content-Type: application/json" -d '{"email":"techadmin@revival.com","password":"TechAdmin123!"}' | python3 -c "import json,sys; print(json.load(sys.stdin)['token'])")
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8000/v1/admin/system-status | python3 -m json.tool
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8000/v1/admin/audit-log | python3 -m json.tool
```

Expected: `system-status` response includes `cognito`, `cron_phase_evaluation` (status `degraded`, "job has never run" — accurate, since the migration was just applied and the nightly job hasn't fired yet), `cron_erasure_finalization` (same), `food_worker` (status depends on whether `/opt/healthsync/food_worker/.env` has both keys set — verify against actual file contents), `turn_server` (status depends on `/opt/healthsync/frontend/.env`'s `VITE_TURN_*` values — per earlier research, `VITE_TURN_USERNAME`/`VITE_TURN_CREDENTIAL` are blank in the current `.env`, so expect `degraded`). `audit-log` response includes real historical entries (settings changes, Google credential rotation from earlier this session, staff logins) if any exist in the dev DB.

- [ ] **Step 4: Confirm the frontend renders the new cards**

Task 6 already restored a reachable "Status" nav item for technical_admin, so this page is now directly reachable. The Vite dev server (already running per earlier session state, port 3000, HMR enabled) should pick up the frontend changes automatically. Log in via the browser as `techadmin@revival.com` / `TechAdmin123!`, confirm you land on "Status" showing the `SystemStatusDashboard` cards including the new `cognito`, `food_worker`, `turn_server`, `cron_phase_evaluation`, `cron_erasure_finalization` entries. Click "Settings" and confirm the `AuditLogViewer` table (Task 5) renders below the Google credential card.

- [ ] **Step 5: Run the full test suite one final time**

Run: `cd fastapi-backend && source venv/bin/activate && python -m pytest -W ignore --no-header --ignore=tests/test_smoke.py --ignore=tests/test_appointments_functional.py --ignore=tests/test_apis.py --ignore=tests/test_e2e_integration.py --ignore=tests/test_user_132.py -q`
Expected: same 5 pre-existing unrelated failures, all new tests passing

Run: `cd frontend && npx tsc --noEmit -p . && npm run build`
Expected: both clean
