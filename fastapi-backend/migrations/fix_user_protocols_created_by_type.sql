-- Fixes a real, live bug found during a migrations-vs-code audit: user_protocols.created_by
-- pre-existed as INTEGER (from an earlier bootstrap migration, likely intended as a
-- staff-id foreign key at the time), but audit_actor_columns.sql's
-- "ADD COLUMN IF NOT EXISTS created_by TEXT" silently no-op'd against it since the
-- column already existed — leaving it INTEGER while its sibling column added by the same
-- migration, updated_by, correctly became TEXT.
--
-- dashboard_repo.py's save_protocol()/save_weekly_targets() INSERT paths write a
-- formatted actor string (e.g. "staff:1:program_admin", from format_staff_actor()) into
-- BOTH created_by and updated_by using the same bound parameter — psycopg cannot deduce
-- a single type for that parameter when the two target columns disagree, and every
-- first-time protocol/weekly-targets save (any patient with no existing user_protocols
-- row) fails with `psycopg.errors.AmbiguousParameter: inconsistent types deduced`.
--
-- All existing created_by values were confirmed NULL before this migration was written
-- (checked via `SELECT created_by FROM user_protocols`), so this ALTER is safe: no data
-- to convert or lose.

ALTER TABLE user_protocols
    ALTER COLUMN created_by TYPE TEXT USING created_by::TEXT;
