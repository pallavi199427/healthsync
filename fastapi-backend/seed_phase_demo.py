"""
Seed script: populate Phase Journey demo data for user 252 (Sagar M).

Usage:
    venv/bin/python3 seed_phase_demo.py --phase 1   # Phase 1 / Awaiting Data
    venv/bin/python3 seed_phase_demo.py --phase 2   # Phase 2 / On Track
    venv/bin/python3 seed_phase_demo.py --phase 3   # Phase 3 / On Track
    venv/bin/python3 seed_phase_demo.py --phase 4   # Phase 4 / Maintenance

Add --reset to wipe existing data for user 252 before seeding.
"""

import argparse
import asyncio
import json
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from random import uniform, seed as rseed

import psycopg
from psycopg.rows import dict_row

# ── Config ────────────────────────────────────────────────────────────────────
USER_ID   = 252
BASE_URL  = "http://localhost/v1"
rseed(42)  # deterministic CGM values

# Baseline clinical values (Phase 1 state)
BASELINE = {
    "weight_kg":        95.0,
    "hba1c":            8.2,
    "vfa_cm2":          110.0,
    # Phase 2 targets (5% weight loss, 1.0pp HbA1c drop)
    "phase2_weight_target_kg":   90.25,
    "phase2_hba1c_drop_target":  1.0,
    "healthy_vfa_threshold_cm2": 100.0,
    "target_tir_pct":            75.0,
}


# ── DB helpers ────────────────────────────────────────────────────────────────

def get_db_url() -> str:
    sys.path.insert(0, ".")
    from src.settings import settings
    return settings.DATABASE_URL


async def reset_user_data(conn):
    print("  Wiping existing data for user 252 ...")
    await conn.execute("DELETE FROM patient_phase_history   WHERE user_id = %s", (USER_ID,))
    await conn.execute("DELETE FROM patient_phase_tracking  WHERE user_id = %s", (USER_ID,))
    await conn.execute("DELETE FROM cgm_points              WHERE user_id = %s AND source = 'seed'", (USER_ID,))
    await conn.execute("DELETE FROM body_metrics            WHERE user_id = %s AND recorded_by = 'seed'", (USER_ID,))
    await conn.execute("DELETE FROM user_reports            WHERE user_id = %s AND generated_by = 'seed'", (USER_ID,))
    print("  Done.")


async def backdate_phase(conn, days_ago: int):
    """Move phase_started_at back so daysInPhase shows a realistic number."""
    started = datetime.now(timezone.utc) - timedelta(days=days_ago)
    await conn.execute(
        "UPDATE patient_phase_tracking SET phase_started_at = %s WHERE user_id = %s",
        (started, USER_ID),
    )
    print(f"  Backdated phase_started_at by {days_ago} days.")


async def seed_cgm(conn, days: int = 14):
    """Insert 96 readings/day (every 15 min) for `days` days with good TIR (~85%)."""
    print(f"  Seeding {days} days of CGM data ...")
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=days)

    rows = []
    t = start
    while t <= now:
        # glucose 110–150 → all in TIR (70–180), TIR ~100%
        mgdl = round(uniform(110, 150), 1)
        rows.append((USER_ID, t, mgdl, "seed", datetime.now(timezone.utc)))
        t += timedelta(minutes=15)

    async with conn.cursor() as cur:
        await cur.executemany(
            "INSERT INTO cgm_points (user_id, ts, mgdl, source, updated_at) VALUES (%s, %s, %s, %s, %s) "
            "ON CONFLICT DO NOTHING",
            rows,
        )
    print(f"  Inserted {len(rows)} CGM readings.")


async def seed_body_metrics(conn, weight_kg: float, vfa_cm2: float, days_ago: int = 0):
    """Insert a body_metrics row."""
    measured = date.today() - timedelta(days=days_ago)
    await conn.execute(
        """
        INSERT INTO body_metrics (user_id, measured_date, weight, vfa_cm2, recorded_by)
        VALUES (%s, %s, %s, %s, 'seed')
        ON CONFLICT DO NOTHING
        """,
        (USER_ID, measured, weight_kg, vfa_cm2),
    )
    print(f"  Body metrics: weight={weight_kg} vfa={vfa_cm2} on {measured}")


async def seed_lab_hba1c(conn, hba1c: float, days_ago: int = 30):
    """Insert a user_reports row with HbA1c value."""
    report_date = date.today() - timedelta(days=days_ago)
    report_json = json.dumps({"hba1c": hba1c})
    await conn.execute(
        """
        INSERT INTO user_reports (user_id, report_date, report_json, generated_by)
        VALUES (%s, %s, %s::jsonb, 'seed')
        """,
        (USER_ID, report_date, report_json),
    )
    print(f"  Lab HbA1c: {hba1c}% on {report_date} ({days_ago}d ago)")


# ── API helpers ───────────────────────────────────────────────────────────────

def api_post(path: str, body: dict | None = None) -> dict:
    url  = f"{BASE_URL}{path}"
    data = json.dumps(body or {}).encode()
    req  = urllib.request.Request(
        url, data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        body = e.read().decode()
        print(f"  [WARN] POST {path} → HTTP {e.code}: {body}")
        return {}


def api_get(path: str) -> dict:
    url = f"{BASE_URL}{path}"
    with urllib.request.urlopen(url) as resp:
        return json.loads(resp.read())


# ── Seed phases ───────────────────────────────────────────────────────────────

async def seed_phase1(conn):
    print("\n[Phase 1] Enrolling — no CGM/lab data (COLD_START / Awaiting Data)")
    # No CGM, no lab — just baseline weight
    await seed_body_metrics(conn, weight_kg=BASELINE["weight_kg"], vfa_cm2=BASELINE["vfa_cm2"], days_ago=14)
    api_post(f"/phases/{USER_ID}/enroll")
    api_post(f"/phases/{USER_ID}/evaluate")
    await backdate_phase(conn, days_ago=7)  # 1 week into Phase 1


async def seed_phase2(conn):
    print("\n[Phase 2] Baseline confirmed, CGM collecting — weight/HbA1c not yet at target (ON_TRACK)")
    # Seed 14 days of good CGM data
    await seed_cgm(conn, days=14)
    # Weight ABOVE target (91.5 > 90.25) so Phase 2 criteria not met → stays in Phase 2
    # VFA still above healthy threshold (105 > 100) so Phase 3 criteria also not met
    await seed_body_metrics(conn, weight_kg=91.5, vfa_cm2=105.0, days_ago=1)
    # HbA1c drop only 0.5pp (< 1.0 threshold) → criteria not met
    await seed_lab_hba1c(conn, hba1c=7.7, days_ago=14)

    api_post(f"/phases/{USER_ID}/enroll")
    api_post(f"/phases/{USER_ID}/confirm-baseline", {
        "baseline_weight_kg":        BASELINE["weight_kg"],
        "baseline_hba1c":            BASELINE["hba1c"],
        "baseline_vfa_cm2":          BASELINE["vfa_cm2"],
        "phase2_weight_target_kg":   BASELINE["phase2_weight_target_kg"],
        "phase2_hba1c_drop_target":  BASELINE["phase2_hba1c_drop_target"],
        "healthy_vfa_threshold_cm2": BASELINE["healthy_vfa_threshold_cm2"],
        "target_tir_pct":            BASELINE["target_tir_pct"],
        "updated_by":                "seed_script",
    })
    # Evaluate — criteria NOT fully met → stays in Phase 2 ON_TRACK
    api_post(f"/phases/{USER_ID}/evaluate")
    await backdate_phase(conn, days_ago=45)  # 45 days into Phase 2


async def seed_phase3(conn):
    print("\n[Phase 3] Phase 2 criteria met → CRITERIA_MET banner shown, awaiting doctor confirm")
    await seed_cgm(conn, days=14)
    # Weight below Phase 2 target (89 < 90.25 ✓), HbA1c drop 1.2pp ✓
    # VFA still above Phase 3 threshold (105 > 100) → Phase 3 criteria NOT yet met
    await seed_body_metrics(conn, weight_kg=89.0, vfa_cm2=105.0, days_ago=1)
    # Good lab: 8.2 - 7.0 = 1.2pp drop (meets Phase 2 threshold of 1.0pp)
    await seed_lab_hba1c(conn, hba1c=7.0, days_ago=14)

    api_post(f"/phases/{USER_ID}/enroll")
    api_post(f"/phases/{USER_ID}/confirm-baseline", {
        "baseline_weight_kg":        BASELINE["weight_kg"],
        "baseline_hba1c":            BASELINE["hba1c"],
        "baseline_vfa_cm2":          BASELINE["vfa_cm2"],
        "phase2_weight_target_kg":   BASELINE["phase2_weight_target_kg"],
        "phase2_hba1c_drop_target":  BASELINE["phase2_hba1c_drop_target"],
        "healthy_vfa_threshold_cm2": BASELINE["healthy_vfa_threshold_cm2"],
        "target_tir_pct":            BASELINE["target_tir_pct"],
        "updated_by":                "seed_script",
    })
    # Evaluate → Phase 2 criteria fully met → status = CRITERIA_MET (no auto-advance)
    r = api_post(f"/phases/{USER_ID}/evaluate")
    print(f"  After evaluate: phase={r.get('currentPhase')} status={r.get('phaseStatus')}")

    # Doctor confirms → advance to Phase 3 / ON_TRACK
    r = api_post(f"/phases/{USER_ID}/confirm-advance?updated_by=seed_script")
    print(f"  After confirm-advance: phase={r.get('currentPhase')} status={r.get('phaseStatus')}")

    await backdate_phase(conn, days_ago=30)  # 30 days into Phase 3


async def seed_phase4(conn):
    print("\n[Phase 4] Phase 3 criteria met (VFA ≤100, meds tapered) → doctor confirms advance")
    await seed_cgm(conn, days=14)
    # VFA below threshold (88 < 100 ✓), weight stable below Phase 2 target ✓
    await seed_body_metrics(conn, weight_kg=88.0, vfa_cm2=88.0, days_ago=1)
    # Discharge-eligible HbA1c: fresh (<90d) real lab below 6.5%
    await seed_lab_hba1c(conn, hba1c=6.3, days_ago=14)

    api_post(f"/phases/{USER_ID}/enroll")
    api_post(f"/phases/{USER_ID}/confirm-baseline", {
        "baseline_weight_kg":        BASELINE["weight_kg"],
        "baseline_hba1c":            BASELINE["hba1c"],
        "baseline_vfa_cm2":          BASELINE["vfa_cm2"],
        "phase2_weight_target_kg":   BASELINE["phase2_weight_target_kg"],
        "phase2_hba1c_drop_target":  BASELINE["phase2_hba1c_drop_target"],
        "healthy_vfa_threshold_cm2": BASELINE["healthy_vfa_threshold_cm2"],
        "target_tir_pct":            BASELINE["target_tir_pct"],
        "updated_by":                "seed_script",
    })
    # Phase 2: criteria met → CRITERIA_MET → doctor confirms → Phase 3
    api_post(f"/phases/{USER_ID}/evaluate")
    api_post(f"/phases/{USER_ID}/confirm-advance?updated_by=seed_script")
    # Phase 3: mark meds tapered + evaluate → CRITERIA_MET → doctor confirms → Phase 4
    api_post(f"/phases/{USER_ID}/mark-medications-tapered")
    api_post(f"/phases/{USER_ID}/evaluate")
    r = api_post(f"/phases/{USER_ID}/confirm-advance?updated_by=seed_script")
    print(f"  After Phase 4 confirm: phase={r.get('currentPhase')} status={r.get('phaseStatus')}")
    await backdate_phase(conn, days_ago=90)   # 90 days into Phase 4 / maintenance


# ── Main ──────────────────────────────────────────────────────────────────────

async def main():
    parser = argparse.ArgumentParser(description="Seed phase demo data for user 252")
    parser.add_argument("--phase", type=int, choices=[1, 2, 3, 4], default=1,
                        help="Target phase to seed (default: 1)")
    parser.add_argument("--reset", action="store_true",
                        help="Wipe existing seed data for user 252 before seeding")
    args = parser.parse_args()

    db_url = get_db_url()
    print(f"Seeding user {USER_ID} → Phase {args.phase}")

    async with await psycopg.AsyncConnection.connect(db_url, row_factory=dict_row) as conn:
        await conn.set_autocommit(True)

        if args.reset:
            await reset_user_data(conn)

        seeders = {1: seed_phase1, 2: seed_phase2, 3: seed_phase3, 4: seed_phase4}
        await seeders[args.phase](conn)

    # Print final state
    print("\n── Result ──────────────────────────────────────────────────────")
    try:
        result = api_get(f"/phases/{USER_ID}")
        print(f"  currentPhase : {result.get('currentPhase')}")
        print(f"  phaseStatus  : {result.get('phaseStatus')}")
        print(f"  dataTier     : {result.get('dataTier')}")
        print(f"  reversalScore: {result.get('reversalScore')}")
        print(f"  daysInPhase  : {result.get('daysInPhase')}")
        print(f"  cgmDays      : {result.get('cgmDaysAvailable')}")
        print(f"  scoreBreakdown: {result.get('scoreBreakdown')}")
    except Exception as e:
        print(f"  Could not fetch result: {e}")

    print("\nDone. Refresh the Phase Journey page in the browser for user 252 (Sagar M).")


if __name__ == "__main__":
    asyncio.run(main())
