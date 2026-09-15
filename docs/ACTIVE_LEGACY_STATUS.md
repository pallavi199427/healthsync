# Active Vs Legacy Status

This file marks which parts of the repository are active runtime code, supporting code, legacy code, reference material, or generated/local artifacts.

Use this before changing or deleting files. If a status is wrong, update this document in the same change as the code move or deletion.

## Status Labels

| Label | Meaning |
|---|---|
| `ACTIVE` | Runs in the current application or is directly imported by active runtime code |
| `SUPPORT` | Used by active code indirectly, for tests, credentials examples, migrations, or development support |
| `LEGACY` | Retained for historical compatibility/reference; not the preferred runtime path |
| `REFERENCE` | Human documentation, clinical references, or examples |
| `GENERATED/LOCAL` | Generated outputs, build artifacts, caches, virtualenvs, or runtime data |

## Top-Level Inventory

| Path | Status | Notes |
|---|---|---|
| `fastapi-backend/` | `ACTIVE` | Main backend service. Owns the active REST API, database access, compute engine, protocol engine, appointments, payments, dashboard, staff auth, and patient workflows. |
| `frontend/` | `ACTIVE` | Staff/doctor React dashboard. Uses FastAPI for business data and the signaling server for telehealth. |
| `fastapi-backend/food_worker/` | `ACTIVE` | Background worker for meal photo analysis. Polls pending meals and writes nutrients back through FastAPI. |
| `webrtc/signalling_server/` | `ACTIVE` | Node.js telehealth signaling service. REST API handles call initiation and push; WebSocket server handles offer/answer/ICE forwarding. |
| `docs/` | `ACTIVE` | Current developer documentation. |
| `documents/` | `REFERENCE` | Product, clinical, credentials, and API reference documents. Not runtime code. |
| `_archive/legacy/protocol/` | `LEGACY` | Legacy Flask-era protocol application, generated protocols, examples, and reference data. Active protocol runtime is consolidated in `fastapi-backend/src/protocol_engines`. |
| `_archive/legacy/appointment_service/` | `LEGACY` | Standalone appointment-service-era test package. Active appointment runtime is in `fastapi-backend/src/appointments`. |
| `migrate_db.py` | `SUPPORT` | Standalone database migration/helper script. Review before running. |
| `FINAL_DELIVERABLES.txt` | `REFERENCE` | Delivery/reference note. |
| `protocol_summary.md` | `REFERENCE` | Protocol summary/reference document. |
| `APPOINTMENT_CODE_OVERVIEW.md` | `REFERENCE` | Appointment code overview/reference document. |

## FastAPI Backend Detail

| Path | Status | Notes |
|---|---|---|
| `fastapi-backend/src/app.py` | `ACTIVE` | FastAPI app factory and ASGI entrypoint. |
| `fastapi-backend/src/routes/` | `ACTIVE` | Active HTTP routes. |
| `fastapi-backend/src/schemas/` | `ACTIVE` | Active Pydantic API schemas. |
| `fastapi-backend/src/repositories/` | `ACTIVE` | Active database access layer. |
| `fastapi-backend/src/services/` | `ACTIVE` | Active business workflows. |
| `fastapi-backend/src/compute/` | `ACTIVE` | Active daily metric compute engine. |
| `fastapi-backend/src/protocol_engines/` | `ACTIVE` | Active protocol engine implementation and active policy JSON. |
| `fastapi-backend/src/appointments/` | `ACTIVE` | Active appointment scheduling implementation. |
| `fastapi-backend/src/external/` | `ACTIVE` | Active external API integration helpers. |
| `fastapi-backend/src/core/` | `ACTIVE` | Active shared infrastructure helpers. |
| `fastapi-backend/src/cron/` | `ACTIVE` | Active scheduled phase evaluation support. |
| `fastapi-backend/tests/` | `SUPPORT` | Backend tests. |
| `fastapi-backend/migrations/` | `SUPPORT` | SQL migrations/support scripts. No centralized migration runner is currently documented. |
| `fastapi-backend/credentials/` | `SUPPORT` | Credential examples and environment-specific secret file locations. Do not commit real secrets. |
| `fastapi-backend/docs/` | `SUPPORT` | Backend-specific docs. |
| `fastapi-backend/progress_card2/` | `REFERENCE` | Progress card artifact/reference unless active imports are added. |
| `fastapi-backend/venv/` | `GENERATED/LOCAL` | Local Python virtualenv. Should not be edited as source. |
| `fastapi-backend/__pycache__/`, `fastapi-backend/.pytest_cache/` | `GENERATED/LOCAL` | Python/test cache artifacts. |

## Frontend Detail

| Path | Status | Notes |
|---|---|---|
| `frontend/src/` | `ACTIVE` | Active React app source. |
| `frontend/src/components/` | `ACTIVE` | Active UI screens and feature components. |
| `frontend/src/services/` | `ACTIVE` | Active frontend API and data-shaping layer. |
| `frontend/src/config/` | `ACTIVE` | Active runtime API configuration. |
| `frontend/src/context/`, `frontend/src/hooks/`, `frontend/src/types/`, `frontend/src/utils/` | `ACTIVE` | Active app support modules. |
| `frontend/test/` | `SUPPORT` | Frontend test fixtures and docs. |
| `frontend/public/` | `SUPPORT` | Static public assets for Vite. |
| `frontend/dist/`, `frontend/node_modules/` | `GENERATED/LOCAL` | Build/dependency artifacts. Should not be edited as source. |

## Food Worker Detail

| Path | Status | Notes |
|---|---|---|
| `fastapi-backend/food_worker/worker.py` | `ACTIVE` | Main polling worker entrypoint. |
| `fastapi-backend/food_worker/calorie_processor.py` | `ACTIVE` | Meal image processing entrypoint. |
| `fastapi-backend/food_worker/meal_analyzer.py`, `fastapi-backend/food_worker/prompt.py`, `fastapi-backend/food_worker/utils.py`, `fastapi-backend/food_worker/api_client.py`, `fastapi-backend/food_worker/config.py` | `ACTIVE` | Worker support modules. |
| `fastapi-backend/food_worker/.env.example` | `SUPPORT` | Example worker configuration. |
| `fastapi-backend/food_worker/.env` | `GENERATED/LOCAL` | Local secrets/config. Do not commit real values. |
| `fastapi-backend/food_worker/__pycache__/` | `GENERATED/LOCAL` | Python cache artifacts. |

## WebRTC Signaling Detail

| Path | Status | Notes |
|---|---|---|
| `webrtc/signalling_server/server.js` | `ACTIVE` | REST API and push notification server. |
| `webrtc/signalling_server/websocket.js` | `ACTIVE` | WebSocket signaling server. |
| `webrtc/signalling_server/push-ios.js`, `push-android.js`, `push-web.js` | `ACTIVE` | Push notification adapters. |
| `webrtc/signalling_server/public/`, `test/`, `test-*.js`, `verify-token.js` | `SUPPORT` | Test clients, diagnostics, and manual verification helpers. |
| `webrtc/signalling_server/node_modules/` | `GENERATED/LOCAL` | Local dependency artifact if present. |

## Protocol Folder Detail

| Path | Status | Notes |
|---|---|---|
| `_archive/legacy/protocol/app/` | `LEGACY` | Legacy Flask-era protocol implementation. Active implementation is under `fastapi-backend/src/protocol_engines`. |
| `_archive/legacy/protocol/static/`, `_archive/legacy/protocol/templates/` | `LEGACY` | Legacy protocol UI/static assets. |
| `_archive/legacy/protocol/external_api_server/` | `LEGACY` | Mock external API server for legacy protocol development. Active backend uses `fastapi-backend/src/protocol_engines/external_api_helper.py` and `src/external/`. |
| `_archive/legacy/protocol/contracts/`, `_archive/legacy/protocol/examples/` | `REFERENCE` | Legacy schemas/examples. |
| `_archive/legacy/protocol/protocols/`, `_archive/legacy/protocol/weekly_targets/`, `_archive/legacy/protocol/stored_protocols/`, `_archive/legacy/protocol/stored_weekly_targets/` | `GENERATED/LOCAL` | Generated protocol and weekly target JSON artifacts. Keep only if needed as fixtures/history. |
| `_archive/legacy/protocol/README.md`, `QUICK_START.md`, `SETUP_GUIDE.md`, `CLINICAL_ALGORITHMS_REFERENCE.md` | `REFERENCE` | Legacy/reference docs. Prefer root `docs/` for current architecture. |

## Appointment Service Folder Detail

| Path | Status | Notes |
|---|---|---|
| `_archive/legacy/appointment_service/tests/` | `LEGACY` | Standalone appointment tests retained from older service layout. Current runtime tests should live in `fastapi-backend/tests`. |
| `_archive/legacy/appointment_service/requirements.txt`, `.env.example` | `LEGACY` | Requirements/config for the old standalone appointment-service test setup. |
| `_archive/legacy/appointment_service/.pytest_cache/`, `_archive/legacy/appointment_service/tests/__pycache__/` | `GENERATED/LOCAL` | Test/Python cache artifacts. |

## Cleanup Recommendations

Do these in separate, reviewed changes:

1. Add `.gitignore` coverage for cache/build/local dependency folders if missing.
2. Move generated protocol JSON needed for tests into a named fixtures folder.
3. Delete `_archive/legacy/appointment_service/` after confirming equivalent backend tests exist.
4. Delete legacy `_archive/legacy/protocol/` runtime code after confirming all active engine behavior is covered in `fastapi-backend/src/protocol_engines`.
5. Remove committed virtualenvs, caches, and build artifacts from source control if they are tracked.
