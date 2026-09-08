# `src.app` Module

## Overview

`src.app` is the FastAPI application entrypoint for the HealthSync backend.

It exists to assemble the HTTP application in one place: environment loading, logging setup, database lifespan wiring, global error formatting, middleware registration, health checks, and route inclusion. Most business behavior lives in route, service, repository, compute, appointment, and protocol modules; this module is the bootstrap layer that makes those pieces available as a running API.

At import time, the module:

- Loads `fastapi-backend/.env` with `python-dotenv`.
- Configures logging from `settings.ENVIRONMENT`.
- Imports the database `lifespan` handler.
- Imports the root API router from `src.routes.api`.
- Creates a module-level FastAPI instance named `app`.

## Quick Start

1. Configure backend environment variables in `fastapi-backend/.env`.
2. Start the app with Uvicorn:

```bash
cd fastapi-backend
uvicorn src.app:app --reload --port 8000
```

3. Confirm it is running:

```bash
curl http://localhost:8000/healthz
```

Expected response:

```json
{"ok": true}
```

## API Reference

### `create_app()`

Builds and returns a configured `FastAPI` application.

```python
from fastapi import FastAPI

from src.app import create_app

app: FastAPI = create_app()
```

Parameters: none.

Returns:

- `FastAPI`: a configured FastAPI application with:
  - database lifespan management from `src.db.lifespan`
  - global exception handlers
  - correlation ID middleware
  - CORS middleware
  - `/healthz` health check
  - all routers included from `src.routes.api.api_router`

Example:

```python
from fastapi.testclient import TestClient

from src.app import create_app


def test_healthz():
    client = TestClient(create_app())
    response = client.get("/healthz")

    assert response.status_code == 200
    assert response.json() == {"ok": True}
```

Notes:

- The function defines several private nested handlers for normalized error responses.
- The `HealthSyncError` handler returns the exception's status code and structured fields.
- The `RequestValidationError` handler converts invalid input values to strings before returning them, which avoids leaking unserializable Python objects into the response.
- The catch-all `Exception` handler logs the failure and returns a generic `500` body with the request ID.

### `app`

Module-level FastAPI instance created by calling `create_app()`.

```python
from src.app import app
```

Parameters: none.

Returns: not a function. This is the already-created `FastAPI` object used by ASGI servers.

Example:

```bash
uvicorn src.app:app --reload --port 8000
```

Use `app` when running the service normally. Use `create_app()` directly in tests or when a caller needs a fresh application instance.

### `GET /healthz`

Lightweight health check registered inside `create_app()`.

Parameters: none.

Returns:

- `200 OK`
- JSON body: `{"ok": true}`

Example:

```bash
curl http://localhost:8000/healthz
```

Response:

```json
{"ok": true}
```

This route only proves the FastAPI process can respond. It does not verify database, Redis, third-party API, S3, or downstream service health.

## Common Patterns

### 1. Run The Backend Locally

Use the module-level `app` object as the ASGI target:

```bash
cd fastapi-backend
uvicorn src.app:app --reload --port 8000
```

This imports `src.app`, loads `.env`, configures logging, creates the FastAPI app, and starts serving all routers included through `src.routes.api`.

### 2. Create An Isolated App In Tests

Use `create_app()` when a test needs to build the application explicitly:

```python
from fastapi.testclient import TestClient

from src.app import create_app


client = TestClient(create_app())


def test_healthz_returns_ok():
    response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"ok": True}
```

This is useful when tests need a predictable app object instead of importing the module-level singleton.

### 3. Raise Structured Application Errors

Route and service code can raise `HealthSyncError` to produce the standard API error shape handled in `src.app`:

```python
from src.exceptions import HealthSyncError


async def get_required_resource(resource_id: int):
    resource = await load_resource(resource_id)
    if resource is None:
        raise HealthSyncError(
            status_code=404,
            error_code="resource_not_found",
            message="Resource not found",
            details={"resource_id": resource_id},
        )

    return resource
```

The response includes `error`, `message`, `details`, and `request_id`. If the status code is `503`, the handler also adds a `Retry-After: 2` response header.

## Gotchas

- Importing `src.app` has side effects: it loads `.env`, configures logging, imports routers, and creates the module-level `app`.
- `create_app()` creates a new FastAPI object each time. That is useful in tests, but repeated calls in production are usually unnecessary.
- The `/healthz` endpoint is shallow. A passing response does not prove PostgreSQL, Redis, S3, OpenAI, Gemini, or calendar integrations are available.
- `CorrelationIDMiddleware` is registered before CORS so exception handlers can read `request.state.request_id`. Be careful when adding middleware that must run earlier.
- CORS origins come from `settings.CORS_ALLOW_ORIGINS`. A missing or wrong `.env` value can make the API look broken from the frontend even when direct `curl` calls work.
- The generic exception handler hides internal error details from clients. Check server logs with the request ID when debugging `500` responses.
- `RequestValidationError` responses stringify invalid input values. This is safer for JSON responses, but tests should compare strings for the `input` field.
- Private nested functions such as `_healthsync_error_handler` and `_validation_error_handler` are implementation details. They are registered with FastAPI but are not meant to be imported or called directly.

## Related

- `src.routes.api`: Aggregates the backend routers and is included by `create_app()`.
- `src.db`: Provides the FastAPI lifespan handler for database setup and teardown.
- `src.settings`: Supplies environment-driven configuration, including CORS origins and environment name.
- `src.logging_config`: Configures application logging before requests are served.
- `src.middleware.CorrelationIDMiddleware`: Attaches request IDs used in error responses and logs.
- `src.exceptions.HealthSyncError`: Application-level exception type converted into structured JSON by this module.
- `src.routes.*`: Feature-specific HTTP route modules exposed through `src.routes.api`.
- `src.appointments`: Appointment routers included alongside the main route modules.
