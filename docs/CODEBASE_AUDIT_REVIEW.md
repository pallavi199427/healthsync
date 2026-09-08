# HealthSync Codebase Audit Review

Re-audited on 2026-05-09 from the current workspace state. This is a static audit plus targeted verification; full end-to-end and real database tests were not run.

Overall score: **52/100**

Update after latest pass: the hard-coded database credential was removed from `migrate_db.py`; the dashboard report/comparison/protocol missing-data paths now raise proper `404 not_found` errors instead of returning fake `{status: 201}` success bodies; the frontend maps those 404s to existing empty states. Body Metrics, Patient Dashboard, and Payment Orders still have the earlier service-layer extraction, and Payment Orders derive amount server-side from `user_plans -> plans`. Production readiness remains blocked by authentication/authorization, secret hygiene, migrations, and test depth.

## Category Scores

| Category | Score | Good | Weak / Concern Files | Concrete Fixes |
|---|---:|---|---|---|
| Architecture / separation | 5/10 | FastAPI routers, schemas, repositories exist. Central app factory in `fastapi-backend/src/app.py:create_app`. | Mixed runtime surfaces: FastAPI, React, food worker, WebRTC. Ad hoc imports like `fastapi-backend/src/routes/nutrition.py` mutating `sys.path`. Massive UI files: `frontend/src/components/PatientDetails.tsx`, `frontend/src/components/ProtocolView.tsx`. | Define service boundaries. Move food worker behind queue/API. Split large React screens into feature modules. |
| Business logic separation | 6/10 | Some services exist: progress, health check, compute. Body Metrics, Patient Dashboard, and Payment Orders initial service extraction are now done. | Nutrition route still orchestrates upload, persistence, compute, and worker dispatch. Protocol/questionnaire modules still have route-level orchestration. | Continue service layer extraction: `NutritionService`, protocol/questionnaire services. Keep repos SQL-only. |
| Modularity / reuse | 5/10 | `apiFetch`, repository base, schemas are reusable. | Duplicate auth patterns. `require_user` is only a header presence check in `fastapi-backend/src/routes/deps.py`. Frontend still uses many `apiFetch<any>` calls. | Create typed clients per API. Replace header identity with authenticated principal. Extract shared DTO mappers. |
| Naming / readability | 6/10 | Many files are domain-named. Some schemas are clear. | Inconsistent casing: `mealId`, `userId`, `dateYYYYMMDD`, snake_case mixed across APIs. Package name `dha_view_old` in `frontend/package.json`. Comments like “CRITICAL FIX” remain in production WebRTC/frontend code. | Normalize naming at API boundary. Rename package/app metadata. Remove incident comments after regression tests exist. |
| Error handling / edge cases | 5/10 | Global exception handler exists in `fastapi-backend/src/app.py`. Dashboard missing report/comparison/protocol paths now raise typed `NotFoundError` responses and the frontend handles those as empty states. | Dashboard notes and note stats still swallow repository exceptions and return empty fallback objects from `fastapi-backend/src/services/dashboard_service.py`. | Continue replacing swallowed exceptions with typed domain errors. Add edge-case tests for invalid clinical inputs. |
| Security risks | 2/10 | JWT helper exists in `fastapi-backend/src/auth.py`. Passwords use bcrypt. `migrate_db.py` now reads `DATABASE_URL` from environment/credential files instead of source. | Most backend routes are unauthenticated. `X-User-Id` can impersonate any patient. WebRTC uses `app.use(cors())` and no auth on call initiation. Runtime `.env` files are still present in backend, frontend, food worker, and WebRTC directories. | Mandatory auth middleware/RBAC. Remove committed/workspace secrets, rotate credentials, and add `.gitignore`. Replace `X-User-Id` with JWT subject. Lock CORS. Add rate limits and audit logs. |
| Database / query design | 4/10 | Parameterized queries are common. Connection pool exists in `fastapi-backend/src/db.py`. | No proper migration system; only two SQL migrations found. Active schema for many tables is implicit. Some dynamic SQL exists, mostly whitelisted, but fragile: `ingest_repo.py`, `nutrition_repo.py`. | Adopt Alembic. Add FK/index migrations for high-volume tables. Document table ownership. Add query explain checks for CGM/daily metrics. |
| API design / validation | 5/10 | Pydantic validation exists, e.g. `fastapi-backend/src/schemas/body_metrics.py`. Payment create-order now derives amount server-side from active plan data and checks user-plan ownership. | Inconsistent REST shapes. Some endpoints return plain dicts without response models. Query identity and body identity mixed. Create-order is still unauthenticated and accepts request `userId` without authenticated principal. | Response models for every route. Replace request identity with auth principal. Versioned API contract tests. |
| Test coverage / quality | 3/10 | Unit tests for auth/settings/schemas and payment/body/dashboard services exist. Frontend has a few component tests. | Several “tests” are print-driven scripts, not assertions: `fastapi-backend/tests/test_apis.py`. DB tests use broad mocks: `fastapi-backend/tests/conftest.py`. Integration tests still validate `X-User-Id` presence rather than authenticated authorization. | Add real integration tests with test Postgres. Add authz tests for every route. Add Playwright smoke tests for core clinical flows. |
| Performance / scalability | 5/10 | Async FastAPI + psycopg pool. Batch glucose endpoint exists. | Local blocking compute is request-coupled in `health_ingest.py`. Food processing is triggered through background tasks/threadpool in `nutrition.py`. WebRTC active calls are in-memory in `server.js`. | Move compute/food processing to Redis/Celery/RQ. Persist call state. Add pagination and server-side limits everywhere. |
| Dependency management | 4/10 | Frontend has lockfile. Backend has pyproject. | Backend has both `pyproject.toml` and unpinned `requirements.txt`; they disagree. `node_modules`, `venv`, and many `__pycache__` directories are present in workspace. No repo-level `.gitignore` content was found. | One dependency source of truth. Pin versions. Add vulnerability scanning. Exclude generated dirs from deployments. |
| Docs / developer experience | 7/10 | Good docs volume: architecture, API map, operations. Settings documented. | Docs drift from code; docs claim auth broadly, but most routes lack auth. Credential docs and env files increase leakage risk. | Generate API docs from OpenAPI. Add verified “how to run tests/migrations/deploy”. Mark legacy docs clearly. |

## Top 10 Critical Issues

1. Most clinical/dashboard APIs are unauthenticated: `fastapi-backend/src/routes/api.py`, `fastapi-backend/src/routes/patient_dashboard.py`.
2. `X-User-Id` is trusted as identity: `fastapi-backend/src/routes/deps.py:require_user`.
3. Secrets/config files are present in repo/workspace: `.env` files under backend, frontend, food worker, WebRTC.
4. WebRTC signaling has open CORS and no auth on call initiation: `webrtc/signalling_server/server.js`.
5. Payment order creation still has no auth and accepts request identity fields: `fastapi-backend/src/routes/payment_orders.py`.
6. No production-grade migration system for the actual schema.
7. Dashboard notes/stat endpoints still swallow repository failures and return empty fallback objects: `fastapi-backend/src/services/dashboard_service.py`.
8. Long-running compute/AI food processing is request-coupled.
9. Test suite does not enforce security or core data-access behavior.
10. Migration runner is still a standalone script instead of an Alembic-managed schema history.

## Top 10 Quick Wins

1. Add a root `.gitignore`, remove `.env`, `venv`, `node_modules`, `__pycache__`, and other generated files from tracking/workspace handoff, then rotate exposed secrets.
2. Rotate the previously exposed database credential and update `DATABASE_URL` in the deployment secret store.
3. Add `Depends(require_staff)` or patient JWT auth to dashboard/body metrics/questionnaire/appointments/payment routes.
4. Replace `require_user` with token-derived user identity.
5. Restrict CORS in FastAPI and WebRTC.
6. Require authenticated principal ownership for payment create/verify flows.
7. Add response models to dashboard/payment/protocol endpoints.
8. Convert print-based tests into assertions.
9. Add Alembic and baseline current schema.
10. Pin backend dependencies.

## Refactoring Roadmap

### Immediate

- Lock down auth/RBAC.
- Remove secrets from the repo/workspace and rotate credentials.
- Restrict CORS.
- Patch remaining unauthenticated payment identity flow.
- Add tests proving unauthorized access fails.

### Short Term

- Introduce Alembic.
- Move nutrition/protocol/questionnaire orchestration into services.
- Add response models.
- Replace `X-User-Id`.
- Add integration tests with test Postgres.

### Long Term

- Split compute/food processing into queue workers.
- Persist WebRTC call state.
- Establish domain modules.
- Add observability.
- Add API contract tests and CI gates for tests/security/migrations.

## Production Readiness

**Partial, but not production-ready for clinical/PHI use.**

The app has useful domain functionality and some architectural scaffolding, but authentication, secret hygiene, migrations, and tests are below production standard.

## CTO Recommendation

Treat this as a functional prototype moving toward productization, not a production clinical platform. Do not expand usage until access control, secret management, migrations, payment correctness, and audit-grade testing are fixed.

The highest-leverage move is a two-week hardening sprint focused only on security, schema control, and route-level correctness before adding features.

## Verification Run

- `./venv/bin/python -m pytest tests/unit/test_payment_order_service.py tests/unit/test_body_metrics_calculator.py tests/unit/test_dashboard_service.py tests/integration/test_users_routes.py tests/integration/test_health_routes.py` passed: 32 tests.
- `./venv/bin/python -m pytest tests/unit/test_dashboard_service.py` passed after the dashboard 404 change: 10 tests.
- `npm run build` passed for the frontend.
- `python3 -m py_compile migrate_db.py` passed.
- Search for the previously exposed `ChangeMeNow2024` database credential returned no matches.
- Search for dashboard fake `{status: 201}` responses returned no backend matches.
- Remaining warnings include Pydantic v1 validator deprecations, FastAPI `regex` query deprecations, Python 3.10 future support warning from `google.api_core`, and deprecated `google.generativeai`.

## Business Logic Separation Work Plan

This is the best starting point for incremental refactoring because it improves maintainability without changing public API behavior.

### Target Rule

- Routes should validate request/identity, call a service, and return a response.
- Services should own business rules, calculations, orchestration, and DTO assembly.
- Repositories should only read/write data.
- Schemas should own request/response contracts.

### First Refactor Candidate: Body Metrics

Status: **Completed initial extraction**

Current concern:

- `BodyMetricsRepository` owns BMI/body-fat/VFA calculations and persistence.
- Routes pass individual fields into the repository.

Proposed structure:

- `fastapi-backend/src/services/body_metrics_service.py`
- `fastapi-backend/src/domain/body_metrics_calculator.py`
- Keep SQL methods in `fastapi-backend/src/repositories/body_metrics_repo.py`

Steps:

1. Move `calculate_bmi`, `calculate_body_fat_percentage`, and `calculate_vfa` into a calculator/domain module.
2. Add `BodyMetricsService.create_metric()` and `BodyMetricsService.update_metric()`.
3. Make routes call the service.
4. Keep repository as SQL-only.
5. Add unit tests for calculations and service behavior.

Completed changes:

- Added `fastapi-backend/src/domain/body_metrics_calculator.py`.
- Added `fastapi-backend/src/services/body_metrics_service.py`.
- Updated `fastapi-backend/src/routes/body_metrics.py` to call the service.
- Updated `fastapi-backend/src/repositories/body_metrics_repo.py` so it only persists precomputed body metric fields.
- Added calculator tests in `fastapi-backend/tests/unit/test_body_metrics_calculator.py`.

### Second Refactor Candidate: Patient Dashboard

Status: **Completed initial extraction**

Previous concern:

- `patient_dashboard.py` calculates age, parses JSON DB fields, assembles patient DTOs, and handles notes fallback.

Proposed structure:

- `fastapi-backend/src/services/dashboard_service.py`
- `fastapi-backend/src/services/dashboard_presenter.py` or DTO helper functions.

Steps:

1. Move `_calculate_age` and `_parse_json_field` into service/helper.
2. Move `list_patients()` assembly into service.
3. Move `get_patient_info()` journey assembly into service.
4. Stop swallowing note fetch exceptions.
5. Add response models.

Completed changes:

- Added `fastapi-backend/src/services/dashboard_service.py`.
- Updated `fastapi-backend/src/routes/patient_dashboard.py` so route handlers delegate to `DashboardService`.
- Updated `fastapi-backend/src/routes/deps.py` with `get_dashboard_service()`.
- Updated `fastapi-backend/src/repositories/dashboard_repo.py:update_note()` so dynamic note update SQL is whitelisted inside the repository.
- Added service tests in `fastapi-backend/tests/unit/test_dashboard_service.py`.
- Replaced fake `{status: 201}` report/comparison/protocol fallback payloads with typed `NotFoundError` responses.
- Updated report/protocol frontend callers to treat those `404` responses as existing empty states.

Remaining cleanup:

- Stop swallowing note/stat repository exceptions once the frontend can handle typed errors.
- Add response models for dashboard endpoints.

### Third Refactor Candidate: Payments

Status: **Completed initial extraction**

Previous concern:

- Razorpay order creation, DB validation, payment verification, invoice generation, email sending, and journey update logic live in route handlers.

Proposed structure:

- `fastapi-backend/src/services/payment_service.py`
- `fastapi-backend/src/external/razorpay_client.py`

Steps:

1. Move Razorpay calls into integration wrapper.
2. Move create-order workflow into `PaymentService.create_order()`.
3. Move verify workflow into `PaymentService.verify_payment()`.
4. Server-side derive plan amount from DB.
5. Add tests for signature mismatch, user mismatch, missing payment, email failure.

Completed changes:

- Added `fastapi-backend/src/services/payment_order_service.py`.
- Added `fastapi-backend/src/external/razorpay_client.py`.
- Updated `fastapi-backend/src/routes/payment_orders.py` so route handlers delegate to `PaymentOrderService`.
- Updated `fastapi-backend/src/routes/deps.py` with `get_payment_order_service()`.
- Added payment user/user-plan lookup helpers to `fastapi-backend/src/repositories/payment_repo.py`.
- Create-order now derives the payable amount from active `plans.price_inr` through `user_plans.plan_id` instead of trusting `CreateOrderRequest.amount`.
- Create-order now rejects user-plan ownership mismatch and non-`pending_payment` user plans.
- Added service tests in `fastapi-backend/tests/unit/test_payment_order_service.py`.
- Re-audit confirmed create-order derives amount from the database and rejects user-plan ownership mismatch.

Remaining cleanup:

- Replace request `userId` with authenticated principal-derived user id.
- Add idempotency handling for repeat create-order / verify-payment calls.
- Add route-level response models for create-order and verify-payment.
