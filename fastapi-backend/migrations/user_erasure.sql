-- Supports DPDP Right to Erasure with a soft-delete grace period rather than immediate,
-- irreversible deletion. Setting pending_erasure_at flags an account for erasure and
-- blocks normal use immediately; the actual permanent deletion (S3 files + cascading
-- DB delete via the foreign keys already in place — see migrations/user_id_foreign_keys.sql
-- for the 6 that were missing before this) happens once the grace period elapses, via a
-- separate finalize step (manual admin trigger for now; a scheduled job can be added
-- later without changing this schema).

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS pending_erasure_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS erasure_requested_by TEXT;

CREATE INDEX IF NOT EXISTS users_pending_erasure_idx ON users (pending_erasure_at)
    WHERE pending_erasure_at IS NOT NULL;
