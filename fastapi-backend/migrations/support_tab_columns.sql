-- Additive columns for program_admin Support tab manual actions:
-- manual/offline payment recording and a plan-action reason note.

ALTER TABLE IF EXISTS payments
    ADD COLUMN IF NOT EXISTS note TEXT;

ALTER TABLE IF EXISTS user_plans
    ADD COLUMN IF NOT EXISTS last_action_reason TEXT;
