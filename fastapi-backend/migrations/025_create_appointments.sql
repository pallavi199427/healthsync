-- Local cache of Google Calendar appointments. Google Calendar is the source
-- of truth (see appointments/services/appointment_service.py); every row here
-- mirrors a calendar event and is upserted after a successful Calendar API
-- call, so this table can serve reads when Google is unreachable and can back
-- the "does this staff member have an appointment with this patient today"
-- check used by video-call authorization (routes/calls.py).
-- Column names (doctor_id, etc.) predate a wider staff_id rename that hasn't
-- happened yet — see appointments/repositories/doctor_repo.py: doctor_id is
-- really just a staff.id, not restricted to the "doctor" role.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS appointments (
    google_event_id  text PRIMARY KEY,
    calendar_id      text NOT NULL,
    doctor_id        text NOT NULL,
    patient_id       text NOT NULL,
    title            text,
    description      text,
    appt_date        date NOT NULL,
    start_time       text NOT NULL,
    end_time         text NOT NULL,
    status           text NOT NULL DEFAULT 'confirmed',
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
    ON appointments (doctor_id, appt_date);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor_patient_date
    ON appointments (doctor_id, patient_id, appt_date);
