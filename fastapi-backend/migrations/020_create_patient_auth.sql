-- Adds real patient login. Login identity (Cognito phone-verified account) is kept
-- in its own table rather than as columns on users, mirroring the existing
-- users/user_profiles split: clinical/business data stays on users, owned by staff
-- workflows; login credentials live here, owned by the patient's own auth actions.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS patient_auth (
    user_id       integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    cognito_sub   text NOT NULL UNIQUE,
    phone         text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_patient_auth_phone ON patient_auth (phone);
