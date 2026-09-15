# HealthSync Codebase Guide

## Repository Layout

```text
healthsync/
├── fastapi-backend/          Main backend service
│   └── food_worker/          Meal image analysis worker
├── frontend/                 React staff dashboard
├── webrtc/signalling_server/ Telehealth signaling and push notifications
├── _archive/legacy/          Legacy code not used as current runtime
├── documents/                Product and API reference documents
├── docs/                     Developer documentation
└── *.py, *.md                Utility scripts and overview docs
```

## FastAPI Backend

The backend lives in `fastapi-backend/src`.

### Application Shell

| Module | Responsibility |
|---|---|
| `app.py` | FastAPI factory, global middleware, error handlers, health check, router inclusion |
| `settings.py` | Pydantic settings loaded from root and credential-specific `.env` files |
| `db.py` | PostgreSQL async pool, lifespan startup/shutdown, transaction-scoped connection dependency |
| `exceptions.py` | Typed application exception hierarchy |
| `middleware.py` | Correlation ID middleware |
| `logging_config.py` | Environment-aware logging setup |
| `constants.py` | Shared constants such as API path helpers |

### Routes

Routes live in `fastapi-backend/src/routes` and `fastapi-backend/src/appointments/routes`.

| Route module | Area |
|---|---|
| `health_ingest.py` | Raw sample ingestion, daily metrics fetch/upsert, recompute |
| `health_readings.py` | Glucose, AGP, HRV, sleep, steps, energy, BP, SpO2, temperature read APIs |
| `health_reports.py` | Progress, XML report ingestion, clinical audit |
| `nutrition.py` | Meal logging, upload, nutrient upsert, food IQ |
| `users.py` | User creation, profile, tracked users, targets |
| `patient_dashboard.py` | Staff dashboard patient list, reports, notes, protocol display |
| `protocol.py` | Protocol engine, scoring, policy lookup, external patient/report helpers |
| `questionnaire.py` | Questionnaire sessions, sync, medication CRUD/history |
| `body_metrics.py` | Body metrics CRUD |
| `lifestyle_info.py` | Lifestyle information CRUD |
| `devices.py` | Device registration, battery updates, device history |
| `lifecycle.py` | Patient lifecycle stage transitions |
| `journey.py` | Patient journey and milestone state |
| `phases.py` | Phase engine enrollment, baseline confirmation, advancement, overrides |
| `exclusion_criteria.py` | Eligibility criteria and user exclusion decisions |
| `payments.py` | Commercial plans, user plans, payments, kit orders, blood tests, lab reports |
| `payment_orders.py` | Razorpay order creation and verification |
| `s3.py` | S3 upload and download helper endpoints |
| `staff_auth.py` | Staff signup and login |
| `config.py` | Frontend-facing config values |

### Dependencies

`src/routes/deps.py` contains FastAPI dependency factories.

Important dependencies:

- `require_user()` reads and validates the `x-user-id` header.
- `get_db()` opens a transaction-scoped async connection.
- `get_*_repo()` constructors wrap the connection in a repository.

Pattern:

```python
@router.get("/example")
async def example(
    x_user_id: str = Depends(require_user),
    health_repo: HealthRepository = Depends(get_health_repo),
):
    return await health_repo.load_something(x_user_id)
```

### Repositories

Repositories live in `fastapi-backend/src/repositories`.

They are thin data access classes around a psycopg `AsyncConnection`. Most route and service code should not issue SQL directly if a suitable repository exists.

Major repositories:

- `health_repo.py`: raw sample ingestion and health metric reads/upserts
- `nutrition_repo.py`: meal and nutrient persistence
- `user_repo.py`: user profile and target data
- `dashboard_repo.py`: patient dashboard aggregates
- `protocol_patient_repo.py`: generated protocol persistence
- `questionnaire_repo.py`: questionnaire, sessions, medication state
- `body_metrics_repo.py`, `lifestyle_repo.py`, `device_repo.py`
- `payment_repo.py`, `staff_repo.py`, `reports_repo.py`
- appointment repositories under `src/appointments/repositories`

### Services

Services live in `fastapi-backend/src/services` and coordinate workflows that do not belong purely in a route or repository.

| Service | Responsibility |
|---|---|
| `compute_trigger.py` | Decide whether metric compute is skipped, async, or blocking |
| `daily_metrics_service.py` | Fetch and shape daily metrics |
| `protocol_service.py` | Validate/normalize baseline, generate protocol, persist, publish externally |
| `phase_engine_service.py` | Phase lifecycle business logic |
| `phase_scoring_engine.py` | Phase score calculation |
| `food_iq_service.py` | Food IQ calculations |
| `progress_service.py` | Progress card/report support |
| `email_service.py`, `invoice_service.py` | Commercial notifications and invoicing |
| `report_analysis/*` | XML parsing, lab report analysis, eligibility engine |

### Compute Engine

The compute package converts raw sensor and nutrition data into daily metrics.

| Module | Responsibility |
|---|---|
| `local_engine.py` | Orchestrates all daily metric computation for one or more days |
| `glucose_metrics.py` | Glucose aggregates and time-in-range metrics |
| `heart_metrics.py` | Heart rate metrics |
| `hrv_metrics.py` | HRV metrics |
| `sleep_metrics.py` | Sleep duration/quality metrics |
| `general_metrics.py` | SpO2 and blood pressure helpers |
| `temperature_metrics.py` | Temperature metrics |
| `ipis_metrics.py` | Insulin-producing islet score metrics |
| `clinical_audit_engine.py` | Clinical audit calculations |

The main public class is `LocalEngine`. Typical use:

```python
runner = LocalEngine(health_repo)
result = await runner.run_for_days(user_id, [20260507])
```

### Protocol Engine

Protocol code lives in `fastapi-backend/src/protocol_engines`.

Important modules:

- `protocol_generator.py`: complete protocol assembly
- `current_state.py`: current metabolic state computation
- `scoring.py`: protocol scoring
- `macro_calculator.py`: calorie/macro targets and deficit bounds
- `meal_distributor.py`: meal-level target distribution
- `medication_timing.py`: medication timing recommendations
- `supplement_optimizer.py`: supplement recommendations
- `weekly_progression.py`: weekly targets
- `final_target.py`, `interim.py`: target state calculations
- `delegate.py`: policy loading helpers

Data-driven policies live in `src/protocol_engines/relationships`:

- `policies/`: phase, scoring, energy, remission, supplement, meal, activity, safety, postprandial rules
- `curves/`: clinical response curves
- `bands/`: banded clinical thresholds
- `formulas/`: formula definitions such as ADAG
- `targets/`: target definitions

### Appointments

Appointments are integrated into the FastAPI backend under `src/appointments`.

| Area | Responsibility |
|---|---|
| `routes/appointments.py` | Slot listing, booking, listing, fetching, cancel, reschedule |
| `routes/availability.py` | Doctor availability and leave management |
| `routes/calendars.py` | Calendar creation and bulk event deletion |
| `routes/upcoming.py` | Upcoming appointment window |
| `services/appointment_service.py` | Google Calendar booking/listing/cancel/reschedule logic |
| `services/slot_service.py` | Free-slot computation |
| `services/availability_service.py` | Availability generation |
| `core/google_client.py` | Google Calendar API client and retry wrapper |
| `core/lock.py` | Redis locking |
| `repositories/*` | Doctor calendar and appointment cache SQL |

## Frontend

The frontend lives in `frontend/src`.

### Runtime Shape

1. `main.tsx` mounts the React app.
2. `AppContext.tsx` owns authentication, selected API config, patient loading, and global app state.
3. `App.tsx` switches between login/signup, loading/error states, and `PatientSelection`.
4. Feature components fetch through service modules and render dashboard sections.

### Key Frontend Folders

| Path | Responsibility |
|---|---|
| `components/` | Main UI screens and feature panels |
| `components/shared/` | Reusable chart/layout primitives |
| `components/sections/` | Patient-detail clinical sections |
| `components/VideoCall/` | Telehealth call UI |
| `services/` | API clients and frontend data shaping |
| `types/` | Shared TypeScript types |
| `utils/` | Pure helpers such as glucose calculations and timezone helpers |
| `hooks/` | Reusable React hooks |
| `config/apiConfig.ts` | Runtime URL detection and API path helper |

### Frontend API Pattern

`services/apiClient.ts` is the preferred fetch wrapper.

```ts
const data = await apiFetch<MyResponse>(url, {
  method: 'POST',
  body: JSON.stringify(payload),
});
```

It:

- adds `Content-Type: application/json` when needed
- injects the stored `Authorization` token when present
- parses JSON and text responses
- throws `ApiCallError` for non-2xx responses

### Telehealth Frontend Pattern

- `telecallService.ts` calls signaling REST APIs.
- `signalingService.ts` wraps WebSocket signaling.
- `webrtcService.ts` manages local/remote media and peer connection behavior.
- `components/VideoCall/*` render the call UI.

## Food Worker

The food worker lives in `fastapi-backend/food_worker`.

| Module | Responsibility |
|---|---|
| `worker.py` | Poll DB for pending meals, mark status, cleanup non-food images, send nutrients to FastAPI |
| `calorie_processor.py` | Load image bytes, quick food check, temporary file handling, call meal analyzer |
| `meal_analyzer.py` | AI nutrition extraction |
| `utils.py` | Food-image check and utility helpers |
| `config.py` | DB and API configuration |
| `prompt.py` | Analysis prompt text |
| `api_client.py` | API helper code |

Worker state machine:

```text
pending -> processing -> done
                  \-> error
non-food -> S3 cleanup + DB row cleanup
```

## WebRTC Signaling Server

The signaling server lives in `webrtc/signalling_server`.

| File | Responsibility |
|---|---|
| `server.js` | Express REST API, static test patient app, push notification dispatch |
| `websocket.js` | WebSocket signaling, active call map, ICE candidate buffering |
| `push-ios.js` | APNs and VoIP push |
| `push-android.js` | Android push |
| `push-web.js` | Web push or polling test push |
| `verify-token.js`, `test-*.js` | Operational/test helpers |

Important REST endpoints:

- `GET /api/health`
- `POST /api/calls/initiate`
- `POST /api/calls/terminate`
- `POST /api/calls/analytics`
- `GET /api/push/poll/:webToken`
- `POST /api/leave-call`

Important WebSocket messages:

- `register`
- `offer`
- `answer`
- `ice-candidate`
- `leave-call`

## Legacy And Generated Areas

`_archive/legacy/protocol/` contains a legacy or standalone protocol application plus generated protocol JSON files. The active backend protocol implementation is consolidated under `fastapi-backend/src/protocol_engines`.

`_archive/legacy/appointment_service/` contains appointment tests and requirements from an earlier service split. Runtime appointment code is now under `fastapi-backend/src/appointments`.

Generated protocol and weekly target JSON files are present under several `_archive/legacy/protocol/*` folders. Treat them as data artifacts unless you are specifically working on protocol history or fixtures.

## How To Add A Feature

Backend feature:

1. Add or update a Pydantic schema in `src/schemas`.
2. Add repository methods in `src/repositories`.
3. Add service logic in `src/services` if the workflow spans multiple repositories or external APIs.
4. Add route handlers in `src/routes`.
5. Include the router in `src/routes/api.py` if it is new.
6. Add tests under `fastapi-backend/tests`.

Frontend feature:

1. Add or update types in `frontend/src/types`.
2. Add API wrapper code in `frontend/src/services`.
3. Add UI in `frontend/src/components` or `components/sections`.
4. Reuse shared primitives and chart components where possible.
5. Add tests beside components when behavior is non-trivial.

Protocol feature:

1. Prefer editing JSON policy data when the rule is data-driven.
2. Update protocol engine code only when the algorithm changes.
3. Keep route wrappers thin; engine modules should remain testable without HTTP.
