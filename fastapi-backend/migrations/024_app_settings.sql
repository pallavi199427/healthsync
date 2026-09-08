-- Key-value store for a small, explicitly allowlisted set of app settings
-- that a technical_admin can edit through the dashboard instead of an
-- operator editing .env files and restarting the server. Only fields that
-- are (a) not secrets and (b) already read fresh from settings.X on every
-- use (so a change takes effect immediately, no restart) are ever written
-- here — the allowlist enforcing that lives in code (src/settings.py's
-- EDITABLE_SETTINGS_KEYS), not in this table's schema.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS app_settings (
    key         text PRIMARY KEY,
    value       text NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    updated_by  text
);
