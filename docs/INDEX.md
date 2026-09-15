# HealthSync Developer Documentation

This documentation is for developers who are new to this codebase but already comfortable building web applications and services.

## Start Here

1. [Architecture](./ARCHITECTURE.md) explains the system boundaries, runtime services, data flows, and external integrations.
2. [Codebase Guide](./CODEBASE_GUIDE.md) maps the major directories and modules to their responsibilities.
3. [API Map](./API_MAP.md) lists the HTTP and WebSocket surfaces exposed by the backend and signaling server.
4. [Operations](./OPERATIONS.md) covers local setup, environment variables, service startup, testing, and common failure modes.
5. [Active Vs Legacy Status](./ACTIVE_LEGACY_STATUS.md) marks which directories are current runtime code, support code, legacy code, reference material, or generated/local artifacts.
6. [DPDP Compliance](./DPDP_COMPLIANCE.md) tracks status against India's Digital Personal Data Protection Act — what's done, what's partial, and what needs a legal/business decision rather than code.
7. [Roles and Permissions](./ROLES_AND_PERMISSIONS.md) describes what the `program_admin` and `technical_admin` staff roles can access and do, backed by file/line references into the route guards and frontend gates that enforce them.
8. [Staff Credentials](./staff_credentials.md) lists seeded development login credentials — development only, never use in production.

## Main Services

| Service | Path | Runtime | Purpose |
|---|---|---|---|
| FastAPI backend | `fastapi-backend/` | Python, FastAPI, PostgreSQL | Main REST API, health ingestion, metrics, protocol generation, appointments, payments, dashboard data |
| React frontend | `frontend/` | React, TypeScript, Vite | Staff/doctor dashboard |
| Food worker | `fastapi-backend/food_worker/` | Python polling worker | Meal photo analysis and nutrient upsert workflow |
| WebRTC signaling | `webrtc/signalling_server/` | Node.js, Express, ws | Telehealth call initiation, push notification, WebRTC signaling |
| Legacy protocol app | `_archive/legacy/protocol/` | Python/Flask-era assets | Legacy/consolidated protocol engine and reference data |
| Appointment service tests | `_archive/legacy/appointment_service/` | Python tests | Standalone appointment test suite retained from service extraction |

## Important Entry Points

| Area | Entry point |
|---|---|
| Backend app factory | `fastapi-backend/src/app.py` |
| Backend router aggregator | `fastapi-backend/src/routes/api.py` |
| Database pool and request transaction | `fastapi-backend/src/db.py` |
| Backend settings | `fastapi-backend/src/settings.py` |
| Frontend root | `frontend/src/App.tsx` |
| Frontend API config | `frontend/src/config/apiConfig.ts` |
| Frontend typed fetch wrapper | `frontend/src/services/apiClient.ts` |
| Food worker loop | `fastapi-backend/food_worker/worker.py` |
| Meal analysis entry | `fastapi-backend/food_worker/calorie_processor.py` |
| Signaling REST server | `webrtc/signalling_server/server.js` |
| Signaling WebSocket server | `webrtc/signalling_server/websocket.js` |
