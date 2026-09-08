import { GlucoseReading } from '../types';
import { calculateDailyMetrics, GlucoseDip } from '../utils/glucoseCalculations';
import { format, parseISO, endOfWeek, eachWeekOfInterval, eachDayOfInterval, getWeek, getYear } from 'date-fns';

export interface WeekData {
  weekNumber: number;
  year: number;
  weekLabel: string;
  value: number; // total dips in the week
  startDate: Date;
  endDate: Date;
}

export interface DayData {
  date: string;
  dayLabel: string;
  value: number; // total dips in the day
  dayDips: number;
  nightDips: number;
}

export interface DipDetail {
  dips: GlucoseDip[];
  summary: {
    total: number;
    dayTime: number;
    nightTime: number;
    avgDuration: number;
    avgNadir: number;
  };
}

/**
 * Get glucose dips aggregated by week of year
 */
export function getGlucoseDipsByWeek(
  readings: GlucoseReading[],
  startDate: Date,
  endDate: Date
): WeekData[] {
  if (readings.length === 0) return [];

  const weeks = eachWeekOfInterval({ start: startDate, end: endDate }, { weekStartsOn: 1 }); // Week starts on Monday

  return weeks.map(weekStart => {
    const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });

    // Filter readings for this week
    const weekReadings = readings.filter(r => {
      const rDate = new Date(r.timestamp);
      return rDate >= weekStart && rDate <= weekEnd;
    });

    // Calculate dips for each day in the week and sum them up
    const days = eachDayOfInterval({ start: weekStart, end: weekEnd });
    let totalDips = 0;

    days.forEach(day => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);

      const dayReadings = weekReadings.filter(r => {
        const time = new Date(r.timestamp);
        return time >= dayStart && time <= dayEnd;
      });

      const metrics = calculateDailyMetrics(dayReadings, [], format(day, 'yyyy-MM-dd'));
      totalDips += metrics.glucoseDips.length;
    });

    const weekNumber = getWeek(weekStart, { weekStartsOn: 1 });
    const year = getYear(weekStart);

    return {
      weekNumber,
      year,
      weekLabel: `W${weekNumber}`,
      value: totalDips,
      startDate: weekStart,
      endDate: weekEnd
    };
  });
}

/**
 * Get glucose dips aggregated by day of week for a specific week
 */
export function getGlucoseDipsByDay(
  readings: GlucoseReading[],
  weekStart: Date
): DayData[] {
  const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: weekStart, end: weekEnd });

  return days.map(day => {
    const dayStart = new Date(day);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(day);
    dayEnd.setHours(23, 59, 59, 999);

    const dayReadings = readings.filter(r => {
      const time = new Date(r.timestamp);
      return time >= dayStart && time <= dayEnd;
    });

    const metrics = calculateDailyMetrics(dayReadings, [], format(day, 'yyyy-MM-dd'));
    const dayDips = metrics.glucoseDips.filter(d => d.isDayTime).length;
    const nightDips = metrics.glucoseDips.filter(d => !d.isDayTime).length;

    return {
      date: format(day, 'yyyy-MM-dd'),
      dayLabel: format(day, 'EEE'), // Mon, Tue, etc.
      value: metrics.glucoseDips.length,
      dayDips,
      nightDips
    };
  });
}

/**
 * Get detailed glucose dips for a specific day
 */
export function getGlucoseDipsDetail(
  readings: GlucoseReading[],
  date: string
): DipDetail {
  const day = parseISO(date);
  const dayStart = new Date(day);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(day);
  dayEnd.setHours(23, 59, 59, 999);

  const dayReadings = readings.filter(r => {
    const time = new Date(r.timestamp);
    return time >= dayStart && time <= dayEnd;
  });

  const metrics = calculateDailyMetrics(dayReadings, [], date);
  const dips = metrics.glucoseDips;

  const summary = {
    total: dips.length,
    dayTime: dips.filter(d => d.isDayTime).length,
    nightTime: dips.filter(d => !d.isDayTime).length,
    avgDuration: dips.length > 0 ? dips.reduce((sum, d) => sum + d.duration, 0) / dips.length : 0,
    avgNadir: dips.length > 0 ? dips.reduce((sum, d) => sum + d.nadir, 0) / dips.length : 0
  };

  return { dips, summary };
}
