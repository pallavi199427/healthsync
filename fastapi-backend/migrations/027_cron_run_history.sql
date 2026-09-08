-- Persisted run history for the nightly APScheduler cron jobs
-- (src/cron/phase_evaluator.py, src/cron/erasure_finalizer.py). Previously
-- these only logged to stdout via the logging module — a technical_admin
-- had no way to see whether last night's run succeeded, when it last ran,
-- or how many records it touched, without grepping server logs. One row
-- per run, keyed by (job_id, started_at) so history accumulates rather
-- than being overwritten — the system-status dashboard reads only the
-- most recent row per job_id.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS cron_run_history (
    id            bigserial PRIMARY KEY,
    job_id        text NOT NULL,
    started_at    timestamptz NOT NULL,
    finished_at   timestamptz NOT NULL,
    status        text NOT NULL,      -- 'success' | 'failed'
    details       jsonb,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cron_run_history_job_started
    ON cron_run_history (job_id, started_at DESC);
