# HealthSync Architecture

## Overview

HealthSync is a multi-service healthcare platform for chronic disease and metabolic health management. It combines staff-facing dashboards, raw wearable ingestion, daily metric computation, AI meal analysis, protocol generation, appointment scheduling, payments, and telehealth signaling.

The current architecture is centered on the FastAPI backend. Older protocol and appointment capabilities have mostly been consolidated into `fastapi-backend/src`, while some legacy folders remain for references, tests, generated artifacts, or standalone tooling.

## Runtime Services

| Service | Default port | Role |
|---|---:|---|
| FastAPI backend | `8000` | Main REST API and business logic |
| React frontend | `5173` in dev, `80` behind nginx in prod | Staff/doctor UI |
| WebRTC REST signaling | `8080` | Call initiation, call termination, push notification dispatch |
| WebRTC socket signaling | `8081` | Offer/answer/ICE forwarding for active calls |
| PostgreSQL | configured by `DATABASE_URL` | Primary relational data store |
| Redis | `6379` by default | Booking locks and short idempotency caches |
| Food worker | no port | Polling worker for pending meal photos |

## High-Level Diagram

```text
Doctor/staff browser
        |
        | React dashboard
        v
frontend/ --------------------------+
        | REST                       |
        v                            |
FastAPI backend --------------------+---------------- PostgreSQL
        |                                                ^
        |                                                |
        | triggers compute                               |
        v                                                |
LocalEngine metric computation                           |
        |                                                |
        +---------------- stores daily metrics -----------+
        |
        +---- Google Calendar, Redis, S3, Razorpay, SMTP
        |
        +---- protocol_engines JSON policies and algorithms

Patient meal upload
        |
        v
FastAPI nutrition routes -> S3 + nutrition_meals row
        |
        v
fastapi-backend/food_worker polls pending meals -> OpenAI/Gemini analysis -> FastAPI nutrient API

Telehealth
        |
        +-- frontend calls signaling REST on :8080
        +-- signaling server sends APNs/FCM/Web push
        +-- peers exchange WebRTC signaling through websocket.js on :8081
```

## Backend Request Architecture

The backend is assembled in `fastapi-backend/src/app.py`.

1. `src.app` loads `.env`, configures logging, creates `FastAPI(lifespan=lifespan)`, registers exception handlers, middleware, `/healthz`, and the root API router.
2. `src.db.lifespan` opens the global async PostgreSQL pool and starts the phase scheduler.
3. Routes obtain a request-scoped transaction with `Depends(get_db)`.
4. Dependency factories in `src/routes/deps.py` wrap the connection in repository classes.
5. Routes validate input using Pydantic schemas in `src/schemas`.
6. Services and repositories do business logic and data access.
7. `HealthSyncError` subclasses are converted to a standard JSON error envelope.

Standard error response:

```json
{
  "error": "validation_error",
  "message": "Request validation failed",
  "details": {},
  "request_id": "..."
}
```

## Data Flow: Health Ingestion And Metrics

1. Client posts raw wearable samples to `POST /v1/health/samples/upload` with `x-user-id`.
2. `HealthRepository.ingest_raw()` persists raw samples idempotently.
3. `LocalEngine` computes daily rows for the affected day.
4. Computed metrics are upserted as daily metric rows.
5. Dashboard and chart endpoints read raw series and daily aggregates through health routes.

Computed domains include glucose, AGP, heart rate, HRV, sleep, blood pressure, SpO2, steps, distance, calories, temperature, nutrition totals, stress index, and IPIS.

## Data Flow: VoiceGluco Assistant

VoiceGluco is a browser assistant served by the FastAPI backend. The browser does not generate health answers locally and does not receive an OpenAI key. It sends the user question to `POST /v1/voicegluco/chat`, and `VoiceGlucoService` returns a grounded answer plus the exact widget payload to render.

1. `GET /voicegluco` serves the controller UI and `GET /voicegluco/harness` serves the widget renderer.
2. The browser posts the chat message, optional `userId`, timezone, and date controls to `POST /v1/voicegluco/chat`.
3. `VoiceGlucoService.chat()` chooses an intent with this order: local clinical/action guardrails, an LLM classifier restricted to the known intent catalog, then deterministic keyword fallback.
4. If `userId` is empty, the service auto-selects the latest patient with CGM data.
5. The service resolves a safe date window. Metric questions use latest available backend data when the UI date mode is automatic; action and unsupported intents do not require a data window.
6. Intent handlers fetch real HealthSync data through repositories such as `HealthRepository`, `NutritionRepository`, and `DashboardRepository`.
7. The answer LLM can produce concise personalized wording from supplied metrics only. An answer-quality guard rejects incomplete or ungrounded wording and falls back to deterministic text.
8. The response returns `spokenAnswer`, `widgetId`, `widgetSpec`, and `dataQuality`; the browser renders only the returned widget data.

Current routed widget domains include glucose timeline, glucose summary, time-in-range, AGP, hypo/hyperglycemia review, heart rate, blood pressure, SpO2, temperature, meals, sleep, steps, HbA1c estimate, and fasting/post-meal comparisons. Action or partial widgets are returned for reorder supplies, clinician alerts, medication reminders, goal changes, safety responses, and unsupported questions.

Safety boundaries:

- Emergency symptoms are routed to a safety response instead of metric analysis.
- The assistant does not diagnose, prescribe, or invent missing data.
- Empty or unavailable backend data returns partial/empty widget data with `dataQuality` explaining the limitation.
- LLM routing is constrained to known intent names; unknown outputs fall back instead of creating new behavior.

## Data Flow: Meal Photo Analysis

1. Frontend logs or uploads a meal through `src/routes/nutrition.py`.
2. Backend stores meal metadata and image information, typically involving S3 for uploaded photos.
3. `fastapi-backend/food_worker/worker.py` polls `nutrition_meals` for `processed = false` and `status = 'pending'`.
4. `fastapi-backend/food_worker/calorie_processor.py` downloads or decodes the image, runs a quick food-image check, and then runs full nutrition analysis.
5. Non-food images are deleted from S3 and removed from related DB rows.
6. Valid meal nutrition is sent back to FastAPI through `POST /v1/nutrition/meals/{mealId}/nutrients`.
7. Backend updates nutrients and can trigger daily metric recompute.

## Data Flow: Protocol Generation

1. Baseline data comes from patient profile, labs, body metrics, lifestyle, questionnaire, and optional external API report transforms.
2. `src/routes/protocol.py` validates and routes protocol requests.
3. `src/services/protocol_service.py` normalizes metabolic aliases and calls the protocol engine.
4. `src/protocol_engines/protocol_generator.py` creates the protocol.
5. `weekly_progression.py`, `macro_calculator.py`, `medication_timing.py`, and `supplement_optimizer.py` fill the concrete protocol plan.
6. JSON policy files in `src/protocol_engines/relationships/` drive curves, formulas, bands, supplement thresholds, meal rules, safety rules, and phase definitions.
7. Generated protocol and weekly progression are persisted through `ProtocolPatientRepository`.
8. The service attempts to publish protocol and weekly targets to the external Revival API; publish failure logs a warning after local generation succeeds.

## Data Flow: Appointments

1. Appointment routes are included in the main backend through `src.appointments`.
2. Availability and appointment endpoints resolve a doctor calendar ID from the database.
3. Booking uses Redis locks to prevent double booking.
4. Google Calendar is the source of truth for appointment events.
5. Local DB cache is updated after booking/cancel/reschedule when a DB connection is available.
6. Some read paths fall back to local DB cache if Google Calendar is unreachable.
7. Notification helper functions send booking, cancellation, and reschedule notifications.

## Data Flow: Telehealth

1. Frontend calls `POST /api/calls/initiate` on the Node signaling REST server.
2. The REST server pre-registers a call ID in shared in-memory state and sends APNs, FCM, or web push.
3. Doctor and patient connect to the WebSocket server and send a `register` message.
4. WebSocket handlers forward WebRTC `offer`, `answer`, and `ice-candidate` messages.
5. ICE candidates are buffered when one peer connects before the other.
6. `leave-call` can be sent over WebSocket or HTTP fallback.

Important limitation: call state is in memory. Restarting the Node process loses active calls and buffered ICE candidates.

## Configuration

Backend settings live in `fastapi-backend/src/settings.py`.

Configuration is loaded in this order:

1. `fastapi-backend/.env`
2. `fastapi-backend/<CREDENTIALS_DIR>/.env`, defaulting to `credentials/dev/.env`
3. Shell or process environment

Key configuration groups:

- Database and async pool: `DATABASE_URL`, `PGPOOL_*`
- Server and CORS: `HOST`, `PORT`, `CORS_ALLOW_ORIGINS`
- Staff auth: `JWT_SECRET`, `JWT_EXPIRE_MINUTES`
- Compute: `COMPUTE_MODE_DEFAULT`, `COMPUTE_AWAIT_MS_DEFAULT`
- AI and storage: `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `AWS_*`, `S3_BUCKET_NAME`
- Calendar: `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_SERVICE_ACCOUNT_FILE`
- Redis: `REDIS_URL`, `BOOKING_LOCK_TTL_SECONDS`
- Payments: `RAZORPAY_*`
- Email: `SMTP_*`, `FROM_EMAIL`, `ADMIN_EMAIL`
- External APIs: `REVIVAL_API_*`, `EXTERNAL_API_URL`

`ENVIRONMENT=prod` enables stricter required-secret validation for selected integrations.

## Cross-Cutting Patterns

- Routes are thin and depend on repositories via FastAPI dependency injection.
- Repositories receive a psycopg async connection and own SQL access.
- Services coordinate business workflows across repositories and external systems.
- Pydantic schemas define request and response contracts.
- Exceptions should use `HealthSyncError` subclasses instead of raw `HTTPException`.
- Request IDs are attached by `CorrelationIDMiddleware` and included in error responses.
- Dates are usually handled as either ISO strings or `YYYYMMDD` integers; timezones matter and should be explicit.

## Known Architectural Risks

- The repository is not a single deployable unit. It contains current services, legacy protocol files, test fixtures, generated protocol JSON, and standalone scripts.
- WebRTC call state is process-local memory.
- Food worker performs direct DB polling and also calls FastAPI, so DB/API consistency matters.
- Some protocol routes call external HTTP APIs synchronously.
- Some appointment service code performs blocking Google API calls inside async route workflows.
- The shallow `/healthz` endpoint only proves the API process is up, not that downstream dependencies are healthy.
