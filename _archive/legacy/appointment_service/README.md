# Legacy Status

`appointment_service/` is retained from an older standalone appointment-service layout.

The active appointment runtime is now integrated into the FastAPI backend:

- `fastapi-backend/src/appointments`
- `fastapi-backend/src/appointments/routes`
- `fastapi-backend/src/appointments/services`
- `fastapi-backend/src/appointments/repositories`

Treat this folder as legacy unless you are comparing old tests or porting coverage into `fastapi-backend/tests`.

See `../../../docs/ACTIVE_LEGACY_STATUS.md` for the repo-wide active/legacy inventory.
