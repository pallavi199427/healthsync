# HealthSync — Codebase Overview

A three-perspective read of the repository as it stands today (2026-09-11): **Software Architect**, **Software Developer**, and **Product Manager**. It supersedes the security/auth claims in `docs/CODEBASE_AUDIT_REVIEW.md` (dated 2026-05-09), which describe a pre-hardening state — see [Note on the prior audit](#note-on-the-prior-audit) for what's changed since.

## Table of Contents

- [What HealthSync Is](#what-healthsync-is)
- [System Architecture](#system-architecture-the-architects-view)
- [Developer View: Code Structure & Maintainability](#developer-view-code-structure--maintainability)
- [Product View: Features, Users, Flows](#product-view-features-users-flows)
- [Cross-Cutting Risks](#cross-cutting-risks)
- [Actionable Questions & Next Steps](#actionable-questions--next-steps)
- [Note on the Prior Audit](#note-on-the-prior-audit)

---

## What HealthSync Is

HealthSync is a chronic-disease / metabolic-health management platform. Patients wear devices and log meals; staff (doctors, health coaches, DHA admins) review data, manage protocols, run telehealth calls, and handle plans/payments/logistics through a React dashboard backed by a single FastAPI service, a background meal-analysis worker, and a Node WebRTC signaling server.

| Service | Path | Runtime |
|---|---|---|
| FastAPI backend | `fastapi-backend/src` | Python 3.10, FastAPI, PostgreSQL, Redis |
| React dashboard | `frontend/` | React + TypeScript + Vite |
| Food worker | `fastapi-backend/food_worker/` | Python polling worker |
| Telehealth signaling | `webrtc/signalling_server/` | Node/Express/ws |

---

## System Architecture (The Architect's View)

### Service topology

```mermaid
flowchart LR
    subgraph Client
        UI[React Dashboard]
        Mobile[Patient Mobile App]
    end

    subgraph Backend["FastAPI Backend :8000"]
        API[API Router]
        AUTH[Actor Resolution\nStaff JWT / Cognito]
        SVC[Services]
        REPO[Repositories]
    end

    PG[(PostgreSQL)]
    REDIS[(Redis\nlocks + idempotency)]
    S3[(S3\nphotos, reports)]
    WORKER[Food Worker\npolling process]
    GCAL[Google Calendar]
    PAY[Razorpay]
    SIGNAL[WebRTC Signaling :8080/:8081]

    UI -- REST + JWT --> API
    Mobile -- REST + Cognito token --> API
    API --> AUTH --> SVC --> REPO --> PG
    SVC --> REDIS
    SVC --> S3
    SVC --> GCAL
    SVC --> PAY
    UI -- call-token --> SIGNAL
    Mobile -- call-token --> SIGNAL
    API -- mints signed call token --> SIGNAL
    WORKER -- polls pending meals --> PG
    WORKER -- posts nutrients --> API
    WORKER -- reads photo --> S3
```

### Request architecture

The backend follows a fairly disciplined layered pattern: **routes → services → repositories → PostgreSQL**, wired through FastAPI `Depends`. This is consistently applied for newer/refactored modules (body metrics, dashboard, payments, patient support) and less so for older ones (protocol, questionnaire still have route-level orchestration per `docs/CODEBASE_AUDIT_REVIEW.md`).

Identity resolution is centralized in `fastapi-backend/src/routes/deps.py`:

- `get_actor()` — resolves either a staff JWT or a verified Cognito patient access token into a single `Actor(kind, id, role)`. A first-time patient token doubles as signup (auto-creates the user row, auto-assigns a doctor by priority).
- `require_patient_access()` — authorizes access to one patient's data: the patient themself, their assigned doctor/DHA, or `program_admin`/`technical_admin` (blanket override).
- `require_staff_actor`, `require_program_admin`, `require_technical_admin` — role-gated dependencies for staff-only and admin-only routes.

Of 39 route modules, only three carry no auth dependency, and each has a legitimate reason: `staff_auth.py` (login/signup, must be reachable pre-token), `config.py` (static, non-sensitive video-call URL), and `system.py` (liveness/readiness probes). This is a materially different picture from the "most routes unauthenticated" finding in the prior audit — see [below](#note-on-the-prior-audit).

### Data flows

**Health ingestion & metrics**

```mermaid
sequenceDiagram
    participant Device
    participant API as FastAPI
    participant Repo as HealthRepository
    participant Engine as LocalEngine (compute)
    participant DB as PostgreSQL

    Device->>API: POST /v1/health/samples/upload
    API->>Repo: ingest_raw() (idempotent)
    Repo->>DB: insert raw samples
    API->>Engine: run_for_days(user_id, [day])
    Engine->>DB: upsert daily metrics (glucose, HRV, sleep, BP, SpO2, steps, IPIS...)
    API-->>Device: 200 OK
```

**Meal photo → nutrition**

```mermaid
sequenceDiagram
    participant App as Patient App
    participant API as FastAPI /nutrition
    participant S3
    participant Worker as food_worker
    participant AI as OpenAI/Gemini

    App->>API: upload meal photo
    API->>S3: store image
    API->>API: insert nutrition_meals (pending)
    loop poll
        Worker->>API: (via DB) find pending meals
    end
    Worker->>S3: fetch image
    Worker->>Worker: quick food-image check
    alt is food
        Worker->>AI: analyze nutrition
        Worker->>API: POST /v1/nutrition/meals/{id}/nutrients
    else not food
        Worker->>S3: delete image
        Worker->>API: cleanup DB row
    end
```

**Telehealth call setup**

```mermaid
sequenceDiagram
    participant Staff as Doctor (React)
    participant API as FastAPI
    participant Signal as Signaling Server
    participant Patient as Patient App

    Staff->>API: POST /v1/calls/authorize
    API-->>Staff: signed call token (2 min expiry, staff+patient bound)
    Staff->>Signal: POST /api/calls/initiate (call token)
    Signal->>Signal: verify JWT signature + purpose claim
    Signal->>Patient: push notification
    Patient->>Signal: WebSocket register
    Staff->>Signal: WebSocket register
    Signal->>Signal: forward offer/answer/ICE
```

**Appointments** — Google Calendar is the source of truth; a local DB cache is updated after booking/cancel/reschedule and used as a fallback read path if Calendar is unreachable. Redis locks prevent double-booking. All appointment routes require `require_staff_actor`.

### Notable architectural choices

- **Single deployable backend, many domains.** Health metrics, nutrition, protocol generation, payments, appointments, patient support, and admin/ops all live in one FastAPI process. This keeps cross-domain transactions simple (e.g., dashboard aggregating across health + payments + support) at the cost of a large blast radius per deploy.
- **Food worker is DB-coupled, not queue-based.** It polls `nutrition_meals` directly rather than consuming from a queue. Simple to operate, but couples worker scaling to DB polling load and makes at-least-once/exactly-once semantics implicit rather than explicit.
- **WebRTC call state is in-memory** in the Node signaling process. A restart drops active calls and buffered ICE candidates — acceptable for current scale, a real limitation if call volume/reliability requirements grow.
- **Two distinct auth mechanisms coexist by design**: staff JWT (`auth.py`) and Cognito-verified patient tokens, unified only at the `Actor` abstraction. This is deliberate (staff and patients have different signup/verification lifecycles) but means every new route has to be told which `Actor.kind`/`role` combinations are valid — there's no single "logged in" check that's automatically correct.
- **Protocol engine is data-driven.** Clinical logic (curves, bands, formulas, safety rules) lives in JSON under `src/protocol_engines/relationships/`, with Python code as the evaluator. This is good for auditability of clinical rules by non-engineers, but means "the protocol" is defined by code + data together — reviewing only the Python misses real behavior changes.

---

## Developer View: Code Structure & Maintainability

### Backend layering health

| Domain | Layering | Notes |
|---|---|---|
| Body metrics, dashboard, payments, patient support | Route → Service → Repository | Recently extracted (per `docs/CODEBASE_AUDIT_REVIEW.md`); service layer owns business rules and DTO assembly, repository is SQL-only |
| Protocol, questionnaire | Route-heavy | Still orchestrate multi-repository workflows at the route level; candidates for the same service extraction already applied elsewhere |
| Nutrition | Mixed | Upload, persistence, compute trigger, and worker dispatch still live close to the route |

### Frontend size outliers

```
ProtocolView.tsx     2391 lines
PatientDetails.tsx   1078 lines
ReportView.tsx         895 lines
PatientSelection.tsx   768 lines
```

`ProtocolView.tsx` at 2391 lines is the single largest maintainability concern in the frontend — any change risks touching unrelated rendering logic. `PatientDetails.tsx` and `PatientSelection.tsx` are large multi-concern screens (the latter also does role-based nav gating, per `docs/ROLES_AND_PERMISSIONS.md` — a UX convenience layer, correctly backed by real backend enforcement).

### Dependency & schema management

- Backend dependency truth is now consolidated: `requirements.txt` is authoritative with exact pins, and `pyproject.toml` explicitly says so in a comment and mirrors it — the "two disagreeing sources" issue from the prior audit appears resolved.
- Migrations: `fastapi-backend/migrations/` has ~20 numbered SQL files (`000`–`028`) plus supplementary ones (audit log, clinical safety, phase engine, a schema snapshot). There's still no Alembic/versioned migration *runner* — migrations are applied by convention, not tooling, which is a real gap for anything beyond a small ops team running them by hand.
- `frontend/package.json` name is still `dha_view_old` — cosmetic, but a real, current signal of the frontend's improvised origin (from an earlier "DHA view" product surface) that's worth renaming.

### Tests

`fastapi-backend/tests/` has both `unit/` and `integration/` subdirectories, including targeted tests for the new auth surface (`unit/test_get_actor.py`, `unit/test_auth.py`, `test_cognito_auth.py`, `test_appointments_functional.py`). This is a meaningfully different picture than "print-driven scripts" — though `test_apis.py`, `test_smoke.py`, and `test_user_132.py` at the top level look like older/ad hoc scripts sitting alongside the newer structured suites, and are worth auditing individually for whether they assert or just print.

### Documentation

Unusually good for a codebase this size: `docs/ARCHITECTURE.md`, `CODEBASE_GUIDE.md`, `API_MAP.md`, `OPERATIONS.md`, `ACTIVE_LEGACY_STATUS.md`, `ROLES_AND_PERMISSIONS.md`, and `DPDP_COMPLIANCE.md` all exist and are current as of early September. The main risk is drift: `ROLES_AND_PERMISSIONS.md` itself flags that `API_MAP.md` "predates all four admin route files" it documents — docs are being updated per-change in some cases but not synchronized as a batch.

### Legacy/archive hygiene

`_archive/legacy/protocol/` and `_archive/legacy/appointment_service/` are explicitly and correctly labeled as legacy in `docs/ACTIVE_LEGACY_STATUS.md`, with the active implementations cross-referenced. This is a good pattern — most repos let this drift silently.

---

## Product View: Features, Usability, User Flows

### User roles and what they can do

From `docs/ROLES_AND_PERMISSIONS.md`, the role model (`StaffRole`) is: `doctor`, `health_coach`, `dha_admin`, `program_admin`, `technical_admin`, plus an implicit `patient` actor kind.

```mermaid
flowchart TD
    Patient([Patient]) --> OwnData[Own health data,\nmeals, appointments]
    Doctor([Doctor]) --> Assigned[Assigned patients'\nclinical data + calls]
    DHA([DHA Admin]) --> Assigned
    HealthCoach([Health Coach]) --> Limited[Narrower assigned-patient access]
    ProgramAdmin([Program Admin]) --> Ops[Staff mgmt, support queue,\nplans/payments/kits, DPDP erasure]
    ProgramAdmin --> AnyPatient[Blanket read: any patient]
    TechAdmin([Technical Admin]) --> Infra[System status, audit log,\napp settings, Google cred rotation]
    TechAdmin --> AnyPatient
```

Two things stand out product-wise:
- **Program Admin and Technical Admin are cleanly separated** (ops/support vs. infrastructure) with no UI crossover — Technical Admin literally has no patient-facing nav. This is a sound design for a healthcare product: infra staff never need patient PHI in their UI.
- **Self-signup is capped at `doctor`/`dha_admin`.** Admin roles can only be granted by an existing `program_admin`, making the admin tier self-perpetuating and closed to accidental privilege escalation via signup — a good default for a PHI-handling product.

### Core patient-facing flows

1. **Onboarding** — Cognito-authenticated first contact auto-creates the patient record and auto-assigns a doctor by priority (or logs a warning and leaves them unassigned if no doctor has priority configured — a silent product gap: an unassigned patient's downstream experience, e.g., who reviews their data, isn't described in the code comment or docs).
2. **Health tracking** — device/wearable ingestion → computed daily metrics (glucose, HRV, sleep, BP, SpO2, steps, IPIS, etc.) surfaced via dashboard and chart views.
3. **Meal logging** — photo upload → async AI analysis → nutrient data appears on the dashboard once the worker completes (no documented UI feedback loop for "still processing" vs. "failed, not food" distinctly called out — worth checking with actual users of `FoodLog.tsx`).
4. **Protocol** — a generated, phased nutrition/medication/supplement plan; `ProtocolView.tsx` (2391 lines) is the corresponding UI, suggesting this is the most complex single feature surface in the product.
5. **Appointments** — staff-driven booking against Google Calendar; there's no direct patient-self-booking route visible in `src/appointments/routes` (`require_staff_actor` gates all of them) — booking is staff-mediated only, which is a real product/UX choice worth confirming is intentional rather than a gap.
6. **Telehealth** — a signed, single-purpose, 2-minute-expiry call token per session; sound security design, but the appointment-check bypass for `program_admin`/`technical_admin` (can start any call, no appointment required) is an operational override worth a product decision on whether it's logged/audited distinctly (the audit log admin route suggests it may already be).

### Compliance as a product feature

`docs/DPDP_COMPLIANCE.md` and the dedicated `data_erasure.py`/`data_export.py` routes show India's DPDP Act compliance is being treated as a first-class feature (grace-period erasure, force-finalize, data export), not an afterthought — notable for a healthcare product operating in India.

### Where product and engineering are visibly out of sync

- `docs/API_MAP.md` is stale relative to shipped admin features (system status, audit log, settings, Google credential rotation) — a PM relying on that doc to describe "what the product can do" would undersell recent admin/ops capability.
- The frontend package is still named `dha_view_old`, hinting the product may have started as a narrower "DHA view" tool before growing into the current multi-role platform — worth confirming this history doesn't still shape any UX assumptions (e.g., navigation defaults, terminology) that no longer fit the broader role set.

---

## Cross-Cutting Risks

1. **Migration tooling gap.** Real schema history exists (~20+ SQL files) but no Alembic or equivalent runner — applying migrations correctly in the right order across environments is a manual/tribal-knowledge process.
2. **`ProtocolView.tsx` size.** At 2391 lines, this is a standing maintainability and review-risk concentration; any bug or regression is disproportionately likely to originate here or be hard to safely change.
3. **Doc synchronization discipline.** Docs are well-maintained *per change* but `API_MAP.md` lagging behind four shipped admin routes shows the update discipline isn't yet systematic across all docs on every change.
4. **Older top-level test scripts** (`test_apis.py`, `test_smoke.py`, `test_user_132.py`) sitting alongside the newer `unit/`/`integration/` structure — worth an explicit pass to confirm which of these assert real behavior vs. print output, since the prior audit specifically flagged this pattern.
5. **In-memory WebRTC call state** — acceptable now, a scaling/reliability ceiling later.
6. **Unassigned-patient path** — a signup with no available doctor (no staff has `assignment_priority` set) proceeds silently with only a log warning; there's no visible product-side handling (alert, staff task, patient-facing message) for this state.

---

## Actionable Questions & Next Steps

**For engineering:**
- Is there an owner and rough timeline for introducing Alembic (or similar) now that ~20+ hand-applied migrations exist?
- Should `ProtocolView.tsx` be split before or alongside the next feature added to it, given its size?
- Can the three top-level test scripts be triaged (delete, convert to real assertions, or move into `unit`/`integration`) in a single pass?
- Is `frontend/package.json`'s `dha_view_old` name safe to rename now, or does anything key off that string?

**For product:**
- What should happen when a new patient signs up and no doctor has `assignment_priority` configured — is silent unassignment acceptable, or does this need a staff-facing alert?
- Is staff-mediated-only appointment booking (no patient self-service booking route) intentional, or a gap versus the target patient experience?
- Should the `program_admin`/`technical_admin` "start any call without an appointment" override be visibly flagged to the patient, beyond being captured in the audit log?
- Now that admin/ops features (system status, audit log, settings, credential rotation) are shipped, should `docs/API_MAP.md` be refreshed as a matter of course, or deprecated in favor of an OpenAPI-generated reference?

**For both:** the last full doc-drift check (`docs/CODEBASE_AUDIT_REVIEW.md`) is from 2026-05-09 and its security findings are now materially out of date (see below) — worth deciding whether to formally supersede it or run a fresh audit pass so it stops being cited as current.

---

## Note on the Prior Audit

`docs/CODEBASE_AUDIT_REVIEW.md` (last updated 2026-05-09, scored 52/100) states "most backend routes are unauthenticated" and that `X-User-Id` is trusted as identity via a `require_user` dependency. As of this exploration:

- `require_user` no longer exists in `fastapi-backend/src/routes/deps.py`. It has been replaced by `get_actor()` / `require_patient_access()` — a real JWT (staff) + Cognito-verified token (patient) identity system with per-patient ownership checks.
- Of 39 backend route modules, only `staff_auth.py`, `config.py`, and `system.py` have no auth dependency, each for a defensible reason (pre-auth login, static non-sensitive config, health probes).
- Appointment routes (flagged in this session's own memory as an auth gap on 2026-09-02) now require `require_staff_actor` on every endpoint checked in `appointments.py`.
- The WebRTC signaling server verifies a signed, purpose-bound, short-expiry call token rather than trusting client-supplied IDs, and restricts CORS to a configured origin allowlist.
- Dedicated tests now exist for the new auth path (`test_get_actor.py`, `test_auth.py`, `test_cognito_auth.py`).

This doesn't mean every finding in that audit is stale — the migration-tooling, large-file, and doc-drift observations still largely hold, and this document doesn't independently re-verify payment/CORS/secret-hygiene details the prior audit raised. But the *headline* security posture ("most routes unauthenticated") is no longer accurate and should not be repeated without re-verification. Recommend either a fresh, dated re-audit or an explicit "superseded" annotation at the top of that file so it isn't cited as current.
