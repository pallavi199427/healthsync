-- Drop fully redundant duplicate indexes: each pair below indexes the exact
-- same columns in the same order. In every case one side already backs a
-- PRIMARY KEY / UNIQUE constraint and is kept; the plain duplicate index is
-- dropped since it adds write-side maintenance cost and disk with zero
-- distinct read benefit (the surviving index already serves the same scans).
--
-- NOTE: body_metrics' idx_body_metrics_user_date / idx_body_metrics_user_date_unique
-- pair was reviewed and intentionally excluded here: the two indexes differ
-- in sort order (DESC vs default ASC) and both are used (see
-- body_metrics_repo.py, phase_repo.py ORDER BY measured_date DESC queries).

DROP INDEX CONCURRENTLY IF EXISTS idx_cgm_user_ts;                          -- dup of cgm_points_pkey (user_id, ts)
DROP INDEX CONCURRENTLY IF EXISTS idx_daily_checks_user_date;               -- dup of unique_user_date (user_id, check_date)
DROP INDEX CONCURRENTLY IF EXISTS idx_exclusion_criteria_key;               -- dup of exclusion_criteria_criteria_key_key (criteria_key)
DROP INDEX CONCURRENTLY IF EXISTS idx_journey_milestones_user_key;          -- dup of idx_journey_milestones_user_milestone_unique (user_id, milestone_key)
DROP INDEX CONCURRENTLY IF EXISTS idx_lifestyle_info_user_id;               -- dup of lifestyle_info_user_id_key (user_id)
DROP INDEX CONCURRENTLY IF EXISTS idx_mealnutr_user_meal;                   -- dup of nutrition_meal_nutrients_pkey (user_id, meal_id)
DROP INDEX CONCURRENTLY IF EXISTS idx_ppt_user_id;                          -- dup of patient_phase_tracking_user_id_key (user_id)
DROP INDEX CONCURRENTLY IF EXISTS idx_user_eligibility_summary_user_id;     -- dup of user_eligibility_summary_user_id_key (user_id)
