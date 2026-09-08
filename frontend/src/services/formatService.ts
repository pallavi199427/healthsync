/**
 * Format Service - handles all data formatting operations
 * No formatting or computation logic should exist in UI components
 */

/**
 * Format a timestamp to show time elapsed (e.g., "5m ago", "2h ago", "3d ago")
 * IMPORTANT: Timestamp is stored in UTC but represents IST time (naive timestamp)
 * We need to treat it as IST when calculating "time ago"
 *
 * @param timestamp - ISO timestamp string (UTC stored, but logically IST)
 * @returns Formatted time string
 */
export function formatTimeAgo(timestamp: string): string {
  // Parse the timestamp as UTC
  const storedDate = new Date(timestamp);

  // Get current time in IST
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30

  // Treat the stored UTC timestamp as if it were IST by adding the offset
  // This converts "2025-12-09 06:00:00 UTC" (stored) to "2025-12-09 11:30:00 UTC" (IST equivalent)
  const istEquivalentTime = storedDate.getTime() + istOffset;

  // Calculate difference between now (in IST) and the stored time (treated as IST)
  const diffMs = now.getTime() - istEquivalentTime;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 60) {
    return `${diffMins}m ago`;
  } else if (diffHours < 24) {
    return `${diffHours}h ago`;
  } else {
    return `${diffDays}d ago`;
  }
}

/**
 * Get initials from a name
 * @param name - Full name
 * @returns Initials (e.g., "John Doe" -> "JD")
 */
export function getInitials(name: string): string {
  return name
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase();
}

/**
 * Format a UTC timestamp as IST locale string
 * IMPORTANT: Timestamp is stored in UTC but represents IST time (naive timestamp)
 * The timestamp like "2025-12-09T16:02:11Z" means 4:02 PM IST, not 4:02 PM UTC
 * We just need to parse and display it as-is, treating the numbers as IST
 *
 * @param timestamp - ISO timestamp string (UTC stored, but logically IST)
 * @returns Formatted IST date/time string (e.g., "9/12/2025, 4:02:11 pm")
 */
export function formatTimestampIST(timestamp: string): string {
  if (!timestamp) return 'No sync data';

  // Parse the timestamp - this gives us the UTC time
  // Example: "2025-12-09T11:02:11Z" → Date object with 11:02:11 UTC
  const date = new Date(timestamp);

  // IMPORTANT: The stored timestamp represents IST time but has UTC label
  // We need to ADD the IST offset to get the actual IST display time
  const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
  const istDate = new Date(date.getTime() + istOffset);

  // Extract components from the IST-adjusted time
  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth() + 1;
  const day = istDate.getUTCDate();
  let hours = istDate.getUTCHours();
  const minutes = istDate.getUTCMinutes();
  const seconds = istDate.getUTCSeconds();

  // Convert to 12-hour format
  const ampm = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12 || 12;

  // Format as IST time
  return `${month}/${day}/${year}, ${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')} ${ampm}`;
}

/**
 * Format a date to a readable string
 * @param date - Date object or ISO string
 * @param format - Format type ('short', 'long', 'time')
 * @returns Formatted date string
 */
export function formatDate(date: Date | string, format: 'short' | 'long' | 'time' = 'short'): string {
  const d = typeof date === 'string' ? new Date(date) : date;

  switch (format) {
    case 'short':
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    case 'long':
      return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    case 'time':
      return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    default:
      return d.toLocaleDateString();
  }
}

/**
 * Format decimal hours to human-readable duration
 * Converts 8.33 hours to "8 hours 20 minutes"
 * @param hours - Decimal hours (e.g., 8.33)
 * @returns Formatted duration string (e.g., "8 hours 20 minutes")
 */
export function formatDuration(hours: number): string {
  if (hours === 0) return '0 minutes';

  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);

  if (h === 0) return `${m} ${m === 1 ? 'minute' : 'minutes'}`;
  if (m === 0) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  return `${h} ${h === 1 ? 'hour' : 'hours'} ${m} ${m === 1 ? 'minute' : 'minutes'}`;
}

/**
 * Format decimal hours to short duration format
 * Converts 8.33 hours to "8h 20m"
 * @param hours - Decimal hours (e.g., 8.33)
 * @returns Short formatted duration (e.g., "8h 20m")
 */
export function formatDurationShort(hours: number): string {
  if (hours === 0) return '0m';

  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);

  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
