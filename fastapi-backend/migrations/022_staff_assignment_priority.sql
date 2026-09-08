-- Supports auto-assigning a doctor to a newly self-signed-up patient. Lower number =
-- higher priority; NULL = not eligible for auto-assignment. Set manually by admins;
-- staff can still reassign any patient at any time via the existing
-- assign_patient_doctor endpoint regardless of this value.
-- Idempotent: safe to run more than once.

ALTER TABLE staff ADD COLUMN IF NOT EXISTS assignment_priority integer;
