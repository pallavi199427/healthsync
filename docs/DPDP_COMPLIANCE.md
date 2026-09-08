# DPDP Compliance Status

Tracks HealthSync's compliance with India's Digital Personal Data Protection Act, 2023
(DPDP). Living document — update it in the same change as any work that affects one of
the items below, the same way `docs/CODEBASE_AUDIT_REVIEW.md` is kept current.

Last updated: 2026-09-03, after a session of security hardening and DPDP-driven feature
work (see `docs/CODEBASE_AUDIT_REVIEW.md` for the full audit history this built on).

## Summary

| Area | Status | Notes |
|---|---|---|
| Security safeguards (access control) | ✅ Done | Broken access control across ~100+ endpoints found and fixed this session — see below |
| Audit logging | 🟡 Partial | Table + logging built; wired into the highest-value mutation endpoints only, not all of them |
| Right to Access (data export) | ✅ Done | Self-service-ready endpoint built and tested |
| Right to Erasure | ✅ Done | Full flag → grace period → automatic finalization flow built and tested |
| Data retention policy | ❌ Not started | No retention/TTL policy exists for health data, PII, or reports |
| Encryption at rest | 🟡 Partial | Passwords hashed; other PII/PHI (DOB, phone, email, lab report content) stored in plaintext |
| Encryption in transit | 🟡 Partial | No app-level HTTPS/HSTS enforcement (relies on a reverse proxy not present in this repo); WebRTC signaling TLS is opportunistic |
| Cross-border data transfer | 🟡 Partial | AWS S3 pinned to India; OpenAI/Google Gemini/Google Calendar/Gmail SMTP send data to US-based processors, undisclosed/unmitigated |
| Consent tracking | ❌ Not started | No consent capture, no consent record anywhere in the schema |
| Breach notification | ❌ Not started | No process, no code hooks (this is largely non-code — see below) |
| Data Protection Officer / Significant Data Fiduciary status | ❓ Unknown | Depends on user-volume thresholds the government sets — a business question |

**Legend**: ✅ Done — genuinely complete and tested. 🟡 Partial — some real work exists,
gaps remain. ❌ Not started — nothing built yet. ❓ Unknown — not a code question at all.

---

## What's done

### Access control (security safeguards)

DPDP Section 8(5) requires "reasonable security safeguards" to prevent a personal data
breach. Before this session, the large majority of backend routes had **no
authentication of any kind** — any caller who knew or guessed a patient's numeric ID
could read (and in several places, write) their glucose readings, medications, lab
reports, eligibility status, and profile data.

Fixed across ~23 route files and 100+ individual endpoints this session. Each fix
verified with a live before/after check (no login → blocked, valid login → works) and a
full backend test-suite run. Two auth models are in use depending on who legitimately
calls each endpoint:
- `require_staff_actor` — staff dashboard endpoints (the large majority).
- `require_user` / `require_self_or_staff` — endpoints reachable by a future patient-
  facing mobile app (which doesn't exist in this repo yet), designed so wiring that
  app's login is the only remaining step once it's built.

See `docs/CODEBASE_AUDIT_REVIEW.md` for the file-by-file record of what was fixed.

### Audit logging (accountability / audit controls)

New `audit_log` table (`fastapi-backend/migrations/audit_log.sql`) — an append-only
record of who did what, to what, and when. Deliberately scoped to **writes/mutations and
data-rights actions only**, not plain reads, to keep volume reasonable while covering the
core accountability question ("who changed or exported this patient's data").

Wired into: staff login (success/failure/rejected), eligibility decisions and exclusions,
medication create/update/stop/delete, protocol saves, and patient notes. **Not yet wired
into roughly 50+ other mutation endpoints** across ~20 other route files — this was a
deliberate "highest-value first" scope decision, not an oversight. Extending coverage to
the rest is a reasonable next step whenever there's time for it.

Architectural note for anyone extending this: `AuditLogRepository` writes on its own
independent database connection, not the request's shared transaction — this is
intentional. The shared per-request transaction rolls back on any exception, and the most
important audit entries (e.g. "login failed") are written immediately before the request
raises that exact exception. If audit writes used the shared transaction, every failure
record would vanish along with the failure it was supposed to document. See the
docstring in `fastapi-backend/src/repositories/audit_log_repo.py` for the full
explanation.

### Right to Access (data export)

`GET /v1/users/{user_id}/data-export` (`fastapi-backend/src/routes/data_export.py`)
bundles a patient's profile, questionnaire responses, medications and medication
history, lifestyle info, body metrics, notes, protocol, payments/kit-orders/blood-tests,
meal logs, and the last 365 days of health time-series readings (glucose, heart rate,
HRV, steps, sleep) into one JSON response.

Accessible by staff (viewing any patient) today, and self-service-ready for a future
patient-facing client via a shared `require_self_or_staff` dependency
(`fastapi-backend/src/routes/deps.py`) — the same pattern used by the existing
`bootstrap.py` mobile-app endpoint. Health time-series data is capped at 365 days per
metric (documented in the response itself) rather than the full unbounded history, since
an unbounded export of years of CGM readings would be impractically large for one JSON
response.

### Right to Erasure (account deletion)

Deliberately built as a **two-step, soft-delete-with-grace-period** design rather than
immediate hard deletion, to protect against an accidental or malicious erasure request
before it becomes irreversible:

1. `DELETE /v1/users/{user_id}` — flags the account (`users.pending_erasure_at`).
   Nothing is deleted yet. Staff-only (`require_program_admin`).
2. `POST /v1/users/{user_id}/cancel-erasure` — undoes the flag within the grace period.
3. A nightly scheduled job (`fastapi-backend/src/cron/erasure_finalizer.py`, runs at
   03:00 UTC alongside the existing phase-evaluation job) finds every account whose
   30-day grace period has elapsed and permanently deletes it: S3-stored files first
   (meal photos, lab reports), then the `users` row, which cascades across every other
   user-owned table via foreign keys.
4. `POST /v1/users/{user_id}/finalize-erasure` — an admin override to skip the wait
   (e.g. an urgent legal request), but only works on an already-flagged account.

Every step writes to the audit log. Tested end-to-end against a real disposable test
account: flag → confirm data survives the grace period → confirm a second flag attempt
is rejected → cancel → confirm finalize refuses to run on a non-pending account →
re-flag → finalize → confirm every trace of the account is actually gone, including a
simulated S3 file.

**What this needed first, and also fixed**: 6 tables (`body_metrics`, `lifestyle_info`,
`medication_history`, `patient_notes`, `user_protocols`, `questionnaire_sessions`) had a
`user_id` column with no foreign key to `users` at all — a plain account delete would
have silently left orphaned data behind in these tables. Added the missing foreign keys
first (`fastapi-backend/migrations/user_id_foreign_keys.sql`), which also surfaced and
removed 3 rows of pre-existing orphaned test data.

**Known gap, decided deliberately**: an account flagged for erasure is NOT currently
blocked from being exported during its grace period. Decided this is fine since nothing
is actually deleted during that window — there's no real conflict between "pending
deletion" and "still exportable" until the grace period actually ends.

**Not yet built**: the actual UI "Delete My Account" button — that belongs in the
patient-facing mobile app, which doesn't exist in this repository yet. Everything this
button would need to call is built and tested; wiring it is the only remaining step.

---

## What's not done (code-level, could still be built)

- **Data retention policy** — no TTL, scheduled cleanup, or retention rule exists for
  health data, PII, or reports beyond a user's own account lifetime. If DPDP or internal
  policy requires deleting data after N years regardless of account status, that's not
  built.
- **Encryption at rest** — only staff passwords are hashed (bcrypt). Patient DOB, phone,
  email, and full lab report content (`user_reports.report_xml`/`report_json`) are
  stored as plain, readable text in the database. Adding field-level encryption
  (`pgcrypto` or application-level) for the most sensitive fields is a real option not
  yet evaluated in depth.
- **Encryption in transit (app-level)** — the FastAPI app itself has no HTTPS
  redirect/HSTS middleware; this repo assumes a reverse proxy (nginx, per
  `docs/OPERATIONS.md`) handles TLS termination in production, which is a common and
  reasonable pattern, but wasn't independently verified as actually configured anywhere.
  The WebRTC signaling server's TLS is opportunistic — it uses HTTPS/WSS only if cert
  files happen to be present at a hardcoded path, and silently falls back to plain
  HTTP/WS otherwise.
- **Data minimization at the edges** — Google Calendar events created for appointments
  carry free-text `title`/`description` fields (route-supplied, unfiltered) that could
  contain a patient's name or visit reason, sent to Google's API with no redaction.
  OpenAI meal-photo calls, by contrast, are well-minimized (image + fixed prompt only).
- **Audit log coverage** — extend beyond the current highest-value endpoints (see
  above) if broader accountability coverage is wanted.
- **Rate limiting beyond login** — login now has brute-force protection
  (`fastapi-backend/src/core/rate_limit.py`); booking, payment, and export/erasure
  endpoints do not, and could be reasonable candidates if abuse becomes a concern.

## What's not a code problem (needs a legal/business decision, not an engineer)

These were deliberately NOT built or guessed at, because they're not something a
codebase audit can responsibly decide:

- **Consent language and mechanism** — DPDP requires consent to be free, specific,
  informed, and revocable. What exactly users should be asked to consent to, and the
  wording of that request, is a legal/policy decision. There is currently no
  consent-tracking field or table anywhere in the schema at all — before building one,
  decide what needs to be consented to first.
- **Cross-border transfer disclosure/consent** — DPDP generally permits sending data
  abroad unless the government blacklists a specific country, but whether patients need
  to be told (or asked) about data going to OpenAI/Google/Gmail (all US-based) is a risk
  and policy call, not an engineering one.
- **Breach notification process** — DPDP requires notifying the Data Protection Board
  and affected users after a personal data breach. This needs an actual operational
  plan (who does what, within what timeframe, using what template) — not code. No such
  process exists today.
- **Significant Data Fiduciary determination** — whether HealthSync crosses the
  government-set thresholds that trigger extra obligations (a Data Protection Officer,
  independent audits, Data Protection Impact Assessments) depends on user volume and
  data sensitivity classifications that are a business fact, not something derivable
  from source code.

---

## Where to look for more detail

- `docs/CODEBASE_AUDIT_REVIEW.md` — the living security/quality audit this DPDP work
  built on, with a file-by-file record of every access-control fix.
- `fastapi-backend/src/core/rate_limit.py`, `fastapi-backend/src/core/s3.py` — reusable
  helpers built or extended for this work.
- `fastapi-backend/src/routes/data_export.py`, `data_erasure.py` — the two DPDP-specific
  endpoints.
- `fastapi-backend/src/cron/erasure_finalizer.py` — the nightly finalization job.
- `fastapi-backend/src/repositories/audit_log_repo.py` — the audit log writer, with an
  important architectural note on why it uses its own database connection.
