-- Generic, append-only audit log for write/mutation and data-rights actions.
-- Scope (per explicit decision): writes/mutations and data-rights actions only
-- (medication changes, protocol saves, eligibility decisions, notes, data exports,
-- erasures, login attempts) — NOT plain reads (viewing glucose data, viewing a report).
-- This complements (does not replace) the existing per-row created_by/updated_by columns
-- from audit_actor_columns.sql: those answer "who last touched this row," this table
-- answers "what happened, in order, including actions on rows that may since have been
-- deleted" (e.g. after an account erasure, per Track 2 task 4).

CREATE TABLE IF NOT EXISTS audit_log (
    id              BIGSERIAL PRIMARY KEY,
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor           TEXT NOT NULL,              -- e.g. "staff:1:program_admin", "system"
    action          TEXT NOT NULL,              -- e.g. "medication.create", "data_export", "login.failed"
    resource_type   TEXT,                       -- e.g. "medication", "user", "protocol" (nullable for actions with no single resource, e.g. login attempts)
    resource_id     TEXT,                       -- stored as text since resource ids vary in type (int, uuid, string)
    metadata        JSONB,                      -- free-form extra detail (e.g. {"reason": "..."} or a diff summary)
    ip_address      TEXT
);

CREATE INDEX IF NOT EXISTS audit_log_occurred_at_idx ON audit_log (occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON audit_log (actor);
CREATE INDEX IF NOT EXISTS audit_log_resource_idx ON audit_log (resource_type, resource_id);
