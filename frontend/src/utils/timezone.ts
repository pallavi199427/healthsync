/**
 * Timezone Utility Functions
 *
 * HealthSync operates on IST (Asia/Kolkata) as the canonical timezone for all
 * day boundaries and data queries. The backend computes all metrics in IST.
 * Frontend must use the same timezone so day splits match.
 *
 * If multi-timezone support is needed in future, add a `timezone` field to the
 * user profile and thread it through here instead of the constant below.
 */

export const APP_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns the app's canonical timezone (IST).
 * All data queries and day boundary calculations must use this value
 * so they stay consistent with the backend.
 */
export function getUserTimezone(): string {
  return APP_TIMEZONE;
}

/**
 * Get timezone offset string for IST: "+05:30"
 */
export function getTimezoneOffset(): string {
  return '+05:30';
}

/**
 * Get human-readable timezone name for IST.
 */
export function getTimezoneName(): string {
  return 'India Standard Time';
}

/**
 * Get today's date in YYYY-MM-DD format in IST.
 * Must match the backend's day boundary (Asia/Kolkata midnight).
 */
export function getTodayInUserTimezone(): string {
  const now = new Date();
  const ist = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  // en-CA gives YYYY-MM-DD format natively
  return ist;
}
