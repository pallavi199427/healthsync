-- Durable, encrypted storage for the Google Calendar service-account
-- credential, letting a technical_admin rotate it from the admin UI
-- instead of editing .env and redeploying. Unlike app_settings (see
-- 024_app_settings.sql), this stores a secret, so the value is only ever
-- written/read as Fernet ciphertext (src/crypto.py) — the encryption key
-- itself (APP_ENCRYPTION_KEY) lives only in .env, never in this table.
-- Single row, fixed id — there is exactly one active Google credential.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS google_credentials (
    id          text PRIMARY KEY,
    ciphertext  text NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    updated_by  text
);
