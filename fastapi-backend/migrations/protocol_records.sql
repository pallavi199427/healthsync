-- Migration: Protocol patient records table
-- Replaces the JSON file store in protocol_engines/patient_data.json

CREATE TABLE IF NOT EXISTS protocol_records (
    id              SERIAL PRIMARY KEY,
    patient_name    TEXT NOT NULL,
    patient_id      TEXT NOT NULL,
    generated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    enhanced_baseline JSONB NOT NULL,
    complete_protocol JSONB NOT NULL,
    weekly_progression JSONB NOT NULL,
    doctor_decisions  JSONB NOT NULL,
    program_config    JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS protocol_records_patient_name_idx
    ON protocol_records (patient_name);

CREATE INDEX IF NOT EXISTS protocol_records_patient_id_idx
    ON protocol_records (patient_id);

CREATE INDEX IF NOT EXISTS protocol_records_generated_at_idx
    ON protocol_records (generated_at DESC);
