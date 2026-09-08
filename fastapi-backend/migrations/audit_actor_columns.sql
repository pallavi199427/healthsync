-- Additive audit columns for authenticated clinical mutations.

ALTER TABLE IF EXISTS user_protocols
    ADD COLUMN IF NOT EXISTS created_by TEXT,
    ADD COLUMN IF NOT EXISTS updated_by TEXT,
    ADD COLUMN IF NOT EXISTS audit_reason TEXT,
    ADD COLUMN IF NOT EXISTS weekly_targets_updated_by TEXT,
    ADD COLUMN IF NOT EXISTS weekly_targets_audit_reason TEXT;

ALTER TABLE IF EXISTS medications
    ADD COLUMN IF NOT EXISTS updated_by TEXT,
    ADD COLUMN IF NOT EXISTS audit_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS deleted_by TEXT,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS clinical_alerts
    ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS review_reason TEXT;

ALTER TABLE IF EXISTS patient_clinical_problems
    ADD COLUMN IF NOT EXISTS review_reason TEXT;

ALTER TABLE IF EXISTS users
    ADD COLUMN IF NOT EXISTS clinical_targets_updated_by TEXT,
    ADD COLUMN IF NOT EXISTS clinical_targets_audit_reason TEXT,
    ADD COLUMN IF NOT EXISTS clinical_targets_updated_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS journey_milestones
    ADD COLUMN IF NOT EXISTS updated_by TEXT,
    ADD COLUMN IF NOT EXISTS audit_reason TEXT;
