# Legacy Archive

This folder contains legacy code retained for reference.

| Path | Status | Replacement |
|---|---|---|
| `protocol/` | Legacy Flask-era protocol app and generated protocol artifacts | `../../fastapi-backend/src/protocol_engines/` |
| `appointment_service/` | Legacy standalone appointment-service test package | `../../fastapi-backend/src/appointments/` and `../../fastapi-backend/tests/` |

Keep changes here rare. Prefer moving useful tests, fixtures, or docs into active locations instead of reviving legacy runtimes.

