-- Adds missing ON DELETE CASCADE foreign keys from user_id columns to users(id).
-- These 6 tables had a user_id column with no formal FK constraint at all, meaning a
-- user delete would silently leave orphaned rows behind instead of cascading like the
-- other ~38 user-owned tables already do. This is a prerequisite for a correct account
-- erasure implementation (DPDP Right to Erasure) and a standalone data-integrity fix.
--
-- One pre-existing orphan was found and removed before this migration was written:
-- body_metrics had 3 rows (ids 27, 28, 29) referencing user_id=999, a user_id that has
-- never existed in the users table (confirmed via SELECT before deleting). Removed via:
--   DELETE FROM body_metrics WHERE id IN (27, 28, 29);
-- Safe to re-run: each ALTER is guarded so it only runs if the constraint is missing.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'body_metrics' AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'body_metrics_user_id_fkey'
    ) THEN
        ALTER TABLE body_metrics
            ADD CONSTRAINT body_metrics_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'lifestyle_info' AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'lifestyle_info_user_id_fkey'
    ) THEN
        ALTER TABLE lifestyle_info
            ADD CONSTRAINT lifestyle_info_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'medication_history' AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'medication_history_user_id_fkey'
    ) THEN
        ALTER TABLE medication_history
            ADD CONSTRAINT medication_history_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'patient_notes' AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'patient_notes_user_id_fkey'
    ) THEN
        ALTER TABLE patient_notes
            ADD CONSTRAINT patient_notes_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'user_protocols' AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'user_protocols_user_id_fkey'
    ) THEN
        ALTER TABLE user_protocols
            ADD CONSTRAINT user_protocols_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'questionnaire_sessions' AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'questionnaire_sessions_user_id_fkey'
    ) THEN
        ALTER TABLE questionnaire_sessions
            ADD CONSTRAINT questionnaire_sessions_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;
