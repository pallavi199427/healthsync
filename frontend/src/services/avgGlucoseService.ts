import { GlucoseReading } from '../types';
import { calculateDailyMetrics } from '../utils/glucoseCalculations';
import { format, endOfWeek, eachWeekOfInterval, eachDayOfInterval, getWeek, getYear } from 'date-fns';

export interface AvgGlucoseWeekData {
  weekNumber: number;
  year: number;
  weekLabel: string;
  value: number;
  startDate: Date;
  endDate: Date;
}

export interface AvgGlucoseDayData {
  date: string;
  dayLabel: string;
  value: number;
  min: number;
  max: number;
}

export function getAvgGlucoseByWeek(readings: GlucoseReading[], startDate: Date, endDate: Date): AvgGlucoseWeekData[] {
  if (readings.length === 0) return [];

  const weeks = eachWeekOfInterval({ start: startDate, end: endDate }, { weekStartsOn: 1 });

  return weeks.map(weekStart => {
    const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: weekStart, end: weekEnd });

    let totalAvg = 0;
    let dayCount = 0;

    days.forEach(day => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);

      const dayReadings = readings.filter(r => {
        const time = new Date(r.timestamp);
        return time >= dayStart && time <= dayEnd;
      });

      if (dayReadings.length > 0) {
        const metrics = calculateDailyMetrics(dayReadings, [], format(day, 'yyyy-MM-dd'));
        totalAvg += metrics.avgGlucose;
        dayCount++;
      }
    });

    return {
      weekNumber: getWeek(weekStart, { weekStartsOn: 1 }),
      year: getYear(weekStart),
      weekLabel: `W${getWeek(weekStart, { weekStartsOn: 1 })}`,
      value: dayCount > 0 ? Math.round(totalAvg / dayCount) : 0,
      startDate: weekStart,
      endDate: weekEnd
    };
  });
}

export function getAvgGlucoseByDay(readings: GlucoseReading[], weekStart: Date): AvgGlucoseDayData[] {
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

    return {
      date: format(day, 'yyyy-MM-dd'),
      dayLabel: format(day, 'EEE'),
      value: metrics.avgGlucose,
      min: metrics.minGlucose,
      max: metrics.maxGlucose
    };
  });
}
