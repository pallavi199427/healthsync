# Active Runtime Status

`fastapi-backend/food_worker/` is an active runtime service.

It processes pending meal photos from the database, runs food detection and nutrition analysis, and sends nutrient results back to the FastAPI backend.

Main entrypoints:

- `worker.py`: polling worker loop
- `calorie_processor.py`: image loading, food check, temporary file handling, analyzer call
- `meal_analyzer.py`: AI nutrition extraction
- `config.py`: DB/API configuration

Operational note: this worker currently uses database polling. The architecture docs recommend replacing this with a queue-backed job model when hardening the system.

See `../../docs/ACTIVE_LEGACY_STATUS.md` for the repo-wide active/legacy inventory.
