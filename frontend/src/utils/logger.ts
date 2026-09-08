/**
 * Dev-only logger utility.
 *
 * - log/warn/info are suppressed in production builds
 * - error always logs (production errors must be visible)
 *
 * Uses Vite's import.meta.env.DEV which is true during `vite dev`
 * and false after `vite build`.
 */

const isDev = import.meta.env.DEV;

export const logger = {
  log: (...args: unknown[]) => { if (isDev) console.log(...args); },
  warn: (...args: unknown[]) => { if (isDev) console.warn(...args); },
  error: (...args: unknown[]) => console.error(...args),
  info: (...args: unknown[]) => { if (isDev) console.info(...args); },
};
