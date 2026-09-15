import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';
import { DaySchedule, LeaveEntry } from '../types';

// ── Backend shape (wire format) ──────────────────────────────────────────────

interface WireSlot {
  start: string;
  end: string;
}

interface WireWeekDay {
  day: string;
  availableSlots: WireSlot[];
}

interface WeekPatternResponse {
  weekly: WireWeekDay[];
}

interface WireDayAvailability {
  date: string;
  available_slots: WireSlot[];
}

interface WireDayAvailabilityResponse {
  date: string;
  availableSlots: WireSlot[];
}

interface AvailabilityRangeResponse {
  availability: WireDayAvailabilityResponse[];
}

// ── Day name mapping ─────────────────────────────────────────────────────────

const SHORT_TO_FULL: Record<string, string> = {
  Mon: 'monday', Tue: 'tuesday', Wed: 'wednesday', Thu: 'thursday',
  Fri: 'friday', Sat: 'saturday', Sun: 'sunday',
};

const FULL_TO_SHORT: Record<string, DaySchedule['day']> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu',
  friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
};

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Fetch the doctor's saved weekly recurring pattern.
 * Returns null if the doctor has no pattern set yet (404 treated as empty).
 */
export async function getWeekPattern(
  doctorId: string,
  _authToken?: string,
): Promise<WireWeekDay[] | null> {
  try {
    const data = await apiFetch<WeekPatternResponse>(
      apiUrl(BACKEND_API_URL, `/availability/${doctorId}/week-pattern`),
    );
    return data.weekly;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'statusCode' in err && (err as { statusCode: number }).statusCode === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Persist the doctor's weekly recurring pattern.
 * Sends only enabled days; disabled days are omitted (no slots = not available).
 */
export async function setWeekPattern(
  doctorId: string,
  _authToken: string,
  days: DaySchedule[],
): Promise<void> {
  const today = new Date();
  const endOfYear = new Date(today.getFullYear(), 11, 31);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  const pattern = days
    .filter(d => d.enabled && d.slots.length > 0)
    .map(d => ({
      day: SHORT_TO_FULL[d.day],
      slots: d.slots.map(s => ({ start: s.start, end: s.end })),
    }));

  await apiFetch<void>(
    apiUrl(BACKEND_API_URL, `/availability/${doctorId}/week-pattern`),
    {
      method: 'POST',
      body: JSON.stringify({ pattern, start_date: fmt(today), end_date: fmt(endOfYear) }),
    },
  );
}

/**
 * Mark a date range as unavailable (leave / absence).
 * Sends one entry per day in the range with empty slots.
 */
export async function markLeave(
  doctorId: string,
  _authToken: string,
  entry: LeaveEntry,
): Promise<void> {
  const dates: WireDayAvailability[] = [];
  const cur = new Date(entry.from + 'T00:00:00');
  const end = new Date(entry.to + 'T00:00:00');

  while (cur <= end) {
    dates.push({
      date: cur.toISOString().slice(0, 10),
      available_slots: [],
    });
    cur.setDate(cur.getDate() + 1);
  }

  await apiFetch<void>(
    apiUrl(BACKEND_API_URL, `/availability/${doctorId}`),
    {
      method: 'POST',
      body: JSON.stringify(dates),
    },
  );
}

/**
 * Fetch blocked (unavailable) dates for a range and return them as LeaveEntry list.
 * Uses GET /v1/availability/{doctor_id} — days with no slots are treated as leave.
 */
export async function getLeaves(
  doctorId: string,
  _authToken: string,
  fromDate: string,
  toDate: string,
): Promise<LeaveEntry[]> {
  try {
    const data = await apiFetch<AvailabilityRangeResponse>(
      apiUrl(BACKEND_API_URL, `/availability/${doctorId}?start_date=${fromDate}&end_date=${toDate}`),
    );
    // Consecutive blocked days are collapsed into a single LeaveEntry
    const blockedDates = data.availability
      .filter(d => d.availableSlots.length === 0)
      .map(d => d.date)
      .sort();

    return collapseToRanges(blockedDates);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'statusCode' in err && (err as { statusCode: number }).statusCode === 404) {
      return [];
    }
    throw err;
  }
}

/**
 * Remove a leave block from the backend by expanding the date range into individual dates
 * and calling DELETE /v1/availability/{doctor_id}.
 */
export async function deleteLeave(
  doctorId: string,
  _authToken: string,
  entry: LeaveEntry,
): Promise<void> {
  const dates: string[] = [];
  const cur = new Date(entry.from + 'T00:00:00');
  const end = new Date(entry.to + 'T00:00:00');
  while (cur <= end) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setDate(cur.getDate() + 1);
  }

  await apiFetch<void>(
    apiUrl(BACKEND_API_URL, `/availability/${doctorId}`),
    {
      method: 'DELETE',
      body: JSON.stringify({ dates }),
    },
  );
}

// ── Shape adapters (wire → frontend types) ───────────────────────────────────

/** Collapses a sorted list of "YYYY-MM-DD" strings into contiguous LeaveEntry ranges. */
function collapseToRanges(dates: string[]): LeaveEntry[] {
  if (dates.length === 0) return [];
  const ranges: LeaveEntry[] = [];
  let rangeStart = dates[0];
  let prev = dates[0];

  for (let i = 1; i < dates.length; i++) {
    const cur = dates[i];
    const prevDate = new Date(prev + 'T00:00:00');
    const curDate = new Date(cur + 'T00:00:00');
    const isConsecutive = (curDate.getTime() - prevDate.getTime()) === 86_400_000;
    if (!isConsecutive) {
      ranges.push({ id: `${rangeStart}_${prev}`, from: rangeStart, to: prev });
      rangeStart = cur;
    }
    prev = cur;
  }
  ranges.push({ id: `${rangeStart}_${prev}`, from: rangeStart, to: prev });
  return ranges;
}

/**
 * Merge a saved week pattern from the backend into the local DaySchedule array.
 * Days not present in the response are left disabled.
 */
export function applyWeekPatternToDays(
  localDays: DaySchedule[],
  wirePattern: WireWeekDay[],
): DaySchedule[] {
  const byDay = new Map(wirePattern.map(w => [w.day.toLowerCase(), w]));

  return localDays.map(d => {
    const wire = byDay.get(SHORT_TO_FULL[d.day]);
    if (!wire || wire.availableSlots.length === 0) {
      return { ...d, enabled: false, slots: [] };
    }
    return {
      ...d,
      enabled: true,
      slots: wire.availableSlots.map((s, i) => ({ id: String(i), start: s.start, end: s.end })),
    };
  });
}
