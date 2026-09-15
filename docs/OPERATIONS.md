# HealthSync Operations Guide

## Prerequisites

- Python 3.10+
- Node.js 18+
- PostgreSQL 12+
- Redis
- AWS credentials and S3 bucket for meal uploads
- OpenAI and Google API keys for meal analysis
- Google service account for appointment calendars
- Razorpay keys when payment flows are enabled

## Backend Setup

```bash
cd fastapi-backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

Create `fastapi-backend/.env` or a credential-specific file such as `fastapi-backend/credentials/dev/.env`.

Minimum development variables:

```env
DATABASE_URL=postgresql+psycopg://user:password@localhost/healthsync
JWT_SECRET=dev-secret
ENVIRONMENT=dev
CORS_ALLOW_ORIGINS=["http://localhost:5173"]
REDIS_URL=redis://localhost:6379/0
```

Start the backend:

```bash
uvicorn src.app:app --reload --port 8000
```

Check:

```bash
curl http://localhost:8000/healthz
curl http://localhost:8000/readyz
curl http://localhost:8000/health/deep
```

## Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Default dev URL:

```text
http://localhost:5173
```

The frontend auto-detects API URLs from `window.location`. For local development, set overrides when needed:

```env
VITE_BACKEND_API_URL=http://localhost:8000
VITE_HEALTH_API_URL=http://localhost:8000
VITE_PATIENT_API_URL=http://localhost:8000
VITE_SIGNALING_API_URL=http://localhost:8080/api
```

## Food Worker Setup

```bash
cd fastapi-backend
pip install -r requirements.txt
python -m food_worker.worker
```

The worker needs DB, API, S3, and AI credentials. It polls pending meals every 30 seconds as a fallback/safety net.

## WebRTC Signaling Setup

```bash
cd webrtc/signalling_server
npm install
node server.js
node websocket.js
```

Defaults:

- REST and push server: `http://localhost:8080/api`
- WebSocket server: `ws://localhost:8081`

If `/home/ubuntu/certs/privkey.pem` and `/home/ubuntu/certs/fullchain.pem` exist, the Node servers use HTTPS/WSS. Otherwise they fall back to HTTP/WS for development.

## Database And Migrations

Migration files currently present:

- `fastapi-backend/migrations/000_normalize_table_ownership.sql`
- `fastapi-backend/migrations/audit_actor_columns.sql`
- `fastapi-backend/migrations/clinical_safety_layer.sql`
- `fastapi-backend/migrations/phase_engine.sql`
- `fastapi-backend/migrations/protocol_records.sql`

There is no single migration runner visible in the repo. Apply SQL migrations using your deployment process or manually through `psql` after reviewing them:

```bash
psql "$DATABASE_URL" -f fastapi-backend/migrations/audit_actor_columns.sql
psql "$DATABASE_URL" -f fastapi-backend/migrations/clinical_safety_layer.sql
psql "$DATABASE_URL" -f fastapi-backend/migrations/phase_engine.sql
psql "$DATABASE_URL" -f fastapi-backend/migrations/protocol_records.sql
```

### Table Ownership

All application tables should be owned by the app's runtime DB role (`healthsync_user` in every current environment — dev, uat, and prod all connect as this role per their `credentials/<env>/.env`). Historically, part of the schema was created by a different bootstrap process running as `postgres`, so ownership was split across two roles. Since the app's runtime role only had DML grants (not ownership) on the `postgres`-owned tables, any migration doing DDL against those tables — such as `ALTER TABLE ... ADD COLUMN` — failed with `must be owner of table`, even though normal reads/writes worked fine.

`fastapi-backend/migrations/000_normalize_table_ownership.sql` fixes this by reassigning every `public` schema table and sequence to `healthsync_user`. It is idempotent and safe to re-run. Run it **first**, before any other migration, and it must be run by a role with sufficient privilege to reassign ownership (e.g. the `postgres` superuser) — `healthsync_user` cannot grant itself ownership:

```bash
psql "$SUPERUSER_DATABASE_URL" -f fastapi-backend/migrations/000_normalize_table_ownership.sql
```

When bootstrapping a new environment (a fresh uat or prod database), either create the schema as `healthsync_user` from the start, or run `000_normalize_table_ownership.sql` immediately after initial schema creation and before applying any other migration. This avoids rediscovering the same ownership-drift failure under deploy pressure.

## Testing

Backend tests:

```bash
cd fastapi-backend
pytest
```

Frontend tests:

```bash
cd frontend
npm test
```

Appointment tests are part of the main backend suite (`fastapi-backend/tests/unit/test_appointments.py`) — no separate command needed.

Live Google Calendar integration test (opt-in, requires dev credentials and a running Redis):

```bash
cd fastapi-backend
RUN_LIVE_GCAL_TESTS=1 pytest tests/integration/test_appointments_live_gcal.py -v
```

Run focused tests while developing; run broader suites before merging changes that touch shared schemas, repositories, compute, or frontend service wrappers.

## Common Local Workflows

### Ingest Health Samples

1. Start PostgreSQL, Redis, and the FastAPI backend.
2. Create or ensure a user exists.
3. Post samples to `/v1/health/samples/upload` with `x-user-id`.
4. Read daily metrics from `/v1/health/metrics/daily`.

### Generate A Protocol

1. Ensure baseline data has required patient profile fields.
2. POST to `/v1/protocol/protocol/validate_baseline`.
3. POST to `/v1/protocol/protocol/generate_complete`.
4. Inspect persisted protocol through dashboard or protocol patient routes.

### Process A Meal Photo

1. Upload/log a meal through the nutrition routes.
2. Run `fastapi-backend/food_worker/worker.py`.
3. Watch worker logs for `pending -> processing -> done`.
4. Confirm nutrient rows through `/v1/nutrition/meals` or daily nutrition metrics.

### Book An Appointment

1. Ensure doctor calendar mapping exists.
2. Ensure Redis is running.
3. Fetch slots through `/v1/appointments/slots`.
4. Book through `POST /v1/appointments`.
5. Confirm event in Google Calendar and local appointment cache.

### Start A Telehealth Call

1. Run `server.js` and `websocket.js`.
2. Frontend calls `/api/calls/initiate`.
3. Patient receives push or test web-poll notification.
4. Both peers register on the WebSocket server.
5. WebRTC offer/answer/ICE messages are forwarded between peers.

## Troubleshooting

### Backend starts but frontend API calls fail

Check:

- `CORS_ALLOW_ORIGINS`
- frontend `VITE_*_URL` overrides
- nginx proxy rules in production
- whether the frontend is calling same-origin `/v1/...` or direct `:8000`

### Health checks

Use `/healthz` only for process liveness. Use `/readyz` when a deploy/load balancer needs to know whether the backend can reach the PostgreSQL TCP endpoint and Redis can answer `PING`. Use `/health/deep` for diagnostics across DB reachability, Redis, S3 config, Google Calendar config, AI key config, payments, SMTP, and Revival API config.

`/health/deep` does not call OpenAI or Gemini because those checks are slow and may cost money. It validates whether required configuration is present.

### `500 internal_error` from backend

Use the `request_id` in the response and search server logs. The generic handler intentionally hides internal details from clients.

### `validation_error` for patient routes

Many routes require the `x-user-id` header. Missing it raises `ValidationError("missing_or_bad_user_id")`.

### Appointment booking conflicts

Booking checks:

- requested start is not in the past
- end is after start
- Redis lock is acquired
- Google Calendar has no overlapping opaque event

If Google Calendar read APIs fail, some list/get paths fall back to the local DB cache and return `X-Data-Source: local-cache`.

### Meal worker leaves meals stuck

Check:

- DB credentials in `fastapi-backend/food_worker/.env`
- `API_BASE_URL`
- S3 bucket and AWS credentials
- OpenAI/Google API keys
- rows in `nutrition_meals` with `status = 'processing'` or `status = 'error'`

### WebRTC call starts but media never connects

Check:

- both REST server and WebSocket server are running
- frontend signaling URL points to the correct host/port
- browser permissions for camera and microphone
- ICE candidate messages are flowing
- Node process did not restart and lose in-memory call state
- network/firewall allows WebRTC peer connectivity

## Deployment Notes

- FastAPI should run behind a process manager or container runtime with environment variables provided securely.
- Production frontend is expected to be served by nginx on port `80`, with API paths reverse-proxied to FastAPI.
- WebRTC signaling REST and WebSocket servers need their own process management.
- Food worker should run as a separate long-lived worker process.
- Redis is required for appointment lock correctness.
- PostgreSQL should use UTC connections; `db.py` sets connection timezone to UTC.
- Secrets should live in credential-specific `.env` files or deployment secret stores, not in source-controlled files.

## Operational Gotchas

- `/healthz` is shallow and does not check DB, Redis, S3, Google Calendar, or AI providers.
- `src.app` creates the module-level FastAPI app at import time.
- Protocol generation may succeed locally even if external publish fails; check warning logs.
- The food worker deletes non-food meals from S3 and DB rather than marking them rejected.
- The Node signaling server stores active calls in memory only.
- Some Google Calendar calls are synchronous library calls wrapped by async route flows; slow Google APIs can affect request latency.
- Date handling mixes `YYYYMMDD` integers, ISO date strings, UTC timestamps, and IST display logic. Normalize deliberately at module boundaries.
