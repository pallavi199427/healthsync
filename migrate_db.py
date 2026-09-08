import asyncio
import asyncpg
import os
import sys
from pathlib import Path

try:
    from dotenv import dotenv_values
except ImportError:  # pragma: no cover - keeps explicit env usage dependency-free
    dotenv_values = None


ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "fastapi-backend"


def _read_env_file(path: Path) -> dict[str, str]:
    if not path.exists() or dotenv_values is None:
        return {}
    return {
        key: value
        for key, value in dotenv_values(path).items()
        if value is not None
    }


def _normalize_asyncpg_url(database_url: str) -> str:
    scheme, separator, rest = database_url.partition("://")
    if not separator:
        return database_url
    if scheme.startswith(("postgresql+", "postgres+")):
        scheme = scheme.split("+", 1)[0]
    return f"{scheme}://{rest}"


def get_database_url() -> str:
    values = _read_env_file(BACKEND_DIR / ".env")
    credentials_dir = (
        os.environ.get("CREDENTIALS_DIR")
        or values.get("CREDENTIALS_DIR")
        or "credentials/dev"
    )
    values.update(_read_env_file(BACKEND_DIR / credentials_dir / ".env"))
    values.update(os.environ)

    database_url = values.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError(
            "DATABASE_URL is required. Set it in the environment, "
            "fastapi-backend/.env, or fastapi-backend/<CREDENTIALS_DIR>/.env."
        )
    return _normalize_asyncpg_url(database_url)


async def main():
    print("Connecting to DB...")
    conn = await asyncpg.connect(get_database_url())
    print("Connected. Running DDMs...")
    try:
        await conn.execute('''
            ALTER TABLE questionnaire_questions ADD COLUMN IF NOT EXISTS is_mandatory BOOLEAN DEFAULT false;
            ALTER TABLE questionnaire_questions ADD COLUMN IF NOT EXISTS metadata JSONB;

            CREATE TABLE IF NOT EXISTS questionnaire_sessions (
                session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id INT NOT NULL,
                status VARCHAR(50) DEFAULT 'DRAFT',
                started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
                completed_at TIMESTAMP WITH TIME ZONE,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
            );

            ALTER TABLE questionnaire_responses ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES questionnaire_sessions(session_id) ON DELETE SET NULL;
        ''')
        print("Done successfully.")
    except Exception as e:
        print(f"Error: {e}")
    finally:
        await conn.close()


async def migrate_appointments():
    """
    Adds the local appointments cache/audit table.
    Written alongside Google Calendar — GCal remains the scheduling engine;
    this table provides a fallback for reads and a full audit trail.
    """
    print("Connecting to DB...")
    conn = await asyncpg.connect(get_database_url())
    print("Connected. Running appointments migration...")
    try:
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS appointments (
                id              BIGSERIAL PRIMARY KEY,
                google_event_id VARCHAR(255) NOT NULL,
                calendar_id     VARCHAR(255) NOT NULL,
                doctor_id       VARCHAR(255) NOT NULL,
                patient_id      VARCHAR(255) NOT NULL,
                title           TEXT NOT NULL,
                description     TEXT NOT NULL DEFAULT '',
                appt_date       DATE NOT NULL,
                start_time      VARCHAR(20) NOT NULL,
                end_time        VARCHAR(20) NOT NULL,
                status          VARCHAR(20) NOT NULL DEFAULT 'confirmed',
                created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE UNIQUE INDEX IF NOT EXISTS appointments_google_event_id_idx
                ON appointments (google_event_id);

            CREATE INDEX IF NOT EXISTS appointments_doctor_date_idx
                ON appointments (doctor_id, appt_date);

            CREATE INDEX IF NOT EXISTS appointments_patient_idx
                ON appointments (patient_id);
        ''')
        print("Appointments migration done successfully.")
    except Exception as e:
        print(f"Error: {e}")
        sys.exit(1)
    finally:
        await conn.close()

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else "main"
    if cmd == "appointments":
        asyncio.run(migrate_appointments())
    else:
        asyncio.run(main())
