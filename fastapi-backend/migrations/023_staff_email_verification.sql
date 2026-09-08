-- Staff self-signup accounts must prove control of their email address before
-- appearing in the program_admin's pending-approval queue. NULL = not yet
-- verified; a timestamp = verified at that time and never cleared afterwards,
-- even if the account is later deactivated by an admin (this records a
-- durable fact, independent of the currently-mutable is_active flag).
-- Idempotent: safe to run more than once.

ALTER TABLE staff ADD COLUMN IF NOT EXISTS email_verified_at timestamp with time zone;

-- Backfill: staff created before this feature existed are grandfathered in as
-- verified (they already passed manual admin scrutiny under the old flow),
-- so this doesn't retroactively lock out active accounts.
UPDATE staff SET email_verified_at = created_at WHERE email_verified_at IS NULL AND is_active = true;
