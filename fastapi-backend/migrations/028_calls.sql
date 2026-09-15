-- Backs the 'welcome_call' journey milestone (and future call-based
-- milestones like assessment/consultation via call_type) with a real
-- record: who called, when, how long, and the outcome. Previously
-- 'welcome_call' had no backend logic at all — it could never leave
-- LOCKED status because nothing wrote to journey_milestones for it.
-- One row per call attempt; program_admin marks it done/not-done from
-- the Patient Support admin UI, which drives journey_milestones the
-- same way kit_orders already drives the 'logistics' milestone.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS calls (
    id                bigserial PRIMARY KEY,
    user_id           integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_plan_id      integer REFERENCES user_plans(id) ON DELETE SET NULL,
    call_type         text NOT NULL DEFAULT 'welcome_call',
    status            text NOT NULL DEFAULT 'pending',   -- pending | scheduled | completed | no_show | cancelled
    scheduled_at      timestamptz,
    completed_at      timestamptz,
    duration_minutes  integer,
    caller_name       text,
    outcome           text,
    notes             text,
    created_by        text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calls_user_id ON calls (user_id);
CREATE INDEX IF NOT EXISTS idx_calls_user_type ON calls (user_id, call_type);
