-- =============================================================================
-- Migration: Normalize table/sequence ownership to the app's runtime role
-- Run order: first, before any other migration in this directory
-- Must be run by a role with sufficient privilege to reassign ownership
-- (e.g. the postgres superuser) — healthsync_user cannot run this itself.
-- =============================================================================
--
-- Historically, part of the schema was created by a bootstrap process running
-- as `postgres`, and part was created later by migrations run as
-- `healthsync_user` (the app's normal runtime role in every environment).
-- That split means DDL migrations touching the `postgres`-owned half fail
-- with "must be owner of table" when applied the normal way, as
-- `healthsync_user`. This migration reassigns everything in `public` to
-- `healthsync_user` so all future migrations behave consistently in every
-- environment. Idempotent: safe to run more than once.

DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tableowner <> 'healthsync_user'
    LOOP
        EXECUTE format('ALTER TABLE public.%I OWNER TO healthsync_user', r.tablename);
    END LOOP;

    FOR r IN
        SELECT c.relname
        FROM pg_class c
        JOIN pg_roles ro ON ro.oid = c.relowner
        WHERE c.relkind = 'S'
          AND c.relnamespace = 'public'::regnamespace
          AND ro.rolname <> 'healthsync_user'
    LOOP
        EXECUTE format('ALTER SEQUENCE public.%I OWNER TO healthsync_user', r.relname);
    END LOOP;
END $$;
