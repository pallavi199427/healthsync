-- Persistent doctor / DHA assignment per patient, for the admin
-- "which doctor has how many patients" Patient Overview view.

ALTER TABLE IF EXISTS users
    ADD COLUMN IF NOT EXISTS assigned_doctor_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assigned_dha_id INTEGER REFERENCES staff(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS users_assigned_doctor_idx ON users (assigned_doctor_id);
CREATE INDEX IF NOT EXISTS users_assigned_dha_idx ON users (assigned_dha_id);
