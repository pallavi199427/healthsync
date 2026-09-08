-- =============================================================================
-- Migration: Clinical Safety Layer V1
-- Additive only: structured clinical problems and alerts extracted from existing
-- reports, questionnaires, CGM, and profile data.
-- =============================================================================

CREATE TABLE IF NOT EXISTS patient_clinical_problems (
    id              BIGSERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    problem_key     TEXT NOT NULL,
    problem_name    TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'suspected'
                    CHECK (status IN ('suspected', 'active', 'resolved', 'ruled_out')),
    severity        TEXT NOT NULL DEFAULT 'info'
                    CHECK (severity IN ('info', 'warning', 'urgent', 'critical')),
    source          TEXT NOT NULL DEFAULT 'system'
                    CHECK (source IN ('report', 'questionnaire', 'cgm', 'doctor', 'system')),
    evidence_json   JSONB NOT NULL DEFAULT '{}',
    review_status   TEXT NOT NULL DEFAULT 'pending'
                    CHECK (review_status IN ('pending', 'accepted', 'dismissed')),
    reviewed_by     TEXT,
    reviewed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS patient_clinical_problems_active_dedupe_idx
    ON patient_clinical_problems (user_id, problem_key, source)
    WHERE status IN ('suspected', 'active') AND review_status <> 'dismissed';

CREATE INDEX IF NOT EXISTS patient_clinical_problems_user_status_idx
    ON patient_clinical_problems (user_id, status, review_status);


CREATE TABLE IF NOT EXISTS clinical_alerts (
    id                   BIGSERIAL PRIMARY KEY,
    user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    alert_type           TEXT NOT NULL,
    severity             TEXT NOT NULL DEFAULT 'info'
                         CHECK (severity IN ('info', 'warning', 'urgent', 'emergency')),
    title                TEXT NOT NULL,
    message              TEXT NOT NULL,
    evidence_json        JSONB NOT NULL DEFAULT '{}',
    evidence_fingerprint TEXT NOT NULL,
    status               TEXT NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active', 'acknowledged', 'resolved', 'dismissed')),
    assigned_to          TEXT,
    triggered_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    acknowledged_at      TIMESTAMPTZ,
    resolved_at          TIMESTAMPTZ,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS clinical_alerts_active_dedupe_idx
    ON clinical_alerts (user_id, alert_type, evidence_fingerprint)
    WHERE status IN ('active', 'acknowledged');

CREATE INDEX IF NOT EXISTS clinical_alerts_user_status_idx
    ON clinical_alerts (user_id, status, severity, triggered_at DESC);
