-- =============================================================================
-- Migration: Phase Progression Engine Tables
-- Run order: after all existing migrations
-- =============================================================================

-- 1. Main phase tracking row (one per patient, mutable)
CREATE TABLE IF NOT EXISTS patient_phase_tracking (
    id                    SERIAL PRIMARY KEY,
    user_id               INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    -- Phase state
    current_phase         SMALLINT NOT NULL DEFAULT 1
                          CHECK (current_phase BETWEEN 1 AND 4),
    phase_status          TEXT NOT NULL DEFAULT 'AWAITING_DATA'
                          CHECK (phase_status IN (
                              'AWAITING_DATA',
                              'ON_TRACK',
                              'FAST_TRACK',
                              'LAGGING',
                              'STALLED'
                          )),
    phase_started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    phase_deadline_at     TIMESTAMPTZ,           -- hard deadline; NULL for Phase 4

    -- Data sufficiency (written by evaluator nightly, read by UI)
    data_tier             TEXT NOT NULL DEFAULT 'COLD_START'
                          CHECK (data_tier IN (
                              'COLD_START',
                              'PARTIAL',
                              'EVALUABLE',
                              'RICHLY_MONITORED'
                          )),
    cgm_days_available    SMALLINT DEFAULT 0,
    last_lab_hba1c        NUMERIC(4,2),          -- most recent confirmed lab HbA1c
    last_lab_hba1c_date   DATE,                  -- date of that lab result

    -- Locked baseline targets (written ONCE by doctor at Phase 1 exit)
    personalized_targets  JSONB NOT NULL DEFAULT '{}',
    baseline_locked       BOOLEAN NOT NULL DEFAULT FALSE,

    -- Score
    reversal_score        SMALLINT NOT NULL DEFAULT 0
                          CHECK (reversal_score BETWEEN 0 AND 100),
    score_breakdown       JSONB NOT NULL DEFAULT '{}',

    last_evaluated_at     TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_ppt_user_id ON patient_phase_tracking(user_id);
CREATE INDEX IF NOT EXISTS idx_ppt_status  ON patient_phase_tracking(phase_status);


-- 2. Immutable audit log (append-only – never UPDATE or DELETE rows here)
CREATE TABLE IF NOT EXISTS patient_phase_history (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_phase      SMALLINT,                    -- NULL on first enrolment
    to_phase        SMALLINT NOT NULL,
    from_status     TEXT,
    to_status       TEXT NOT NULL,
    reason          TEXT NOT NULL,
    -- Allowed reasons:
    --   'enrolled'                 patient first enrolled in phase engine
    --   'doctor_confirmed_baseline' doctor locked Phase 1 baseline
    --   'criteria_met'             engine detected all unlock criteria passed
    --   'fast_track'               criteria met before 50% of deadline
    --   'deadline_lagging'         approaching hard deadline
    --   'deadline_stalled'         hard deadline passed
    --   'doctor_manual_override'   doctor manually reset a stalled patient
    changed_by      TEXT NOT NULL,
    -- Format: 'system_cron' | 'doctor:<user_id>'
    score_at_change SMALLINT,
    notes           TEXT,                        -- free text from doctor override modal
    changed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pph_user_id    ON patient_phase_history(user_id);
CREATE INDEX IF NOT EXISTS idx_pph_changed_at ON patient_phase_history(changed_at DESC);
