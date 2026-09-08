import { GlucoseReading } from '../types';
import { calculateDailyMetrics } from '../utils/glucoseCalculations';
import { format, endOfWeek, eachWeekOfInterval, eachDayOfInterval, getWeek, getYear } from 'date-fns';

export interface TIRWeekData {
  weekNumber: number;
  year: number;
  weekLabel: string;
  tir: number;
  tbr: number;
  tar: number;
  startDate: Date;
  endDate: Date;
}

export interface TIRDayData {
  date: string;
  dayLabel: string;
  tir: number;
  tbr: number;
  tar: number;
}

export interface TIRDetail {
  tir: number;
  tbr: number;
  tar: number;
  tirHours: number;
  tbrHours: number;
  tarHours: number;
  tbrEpisodes: number;
  tarEpisodes: number;
}

export function getTIRByWeek(readings: GlucoseReading[], startDate: Date, endDate: Date): TIRWeekData[] {
  if (readings.length === 0) return [];

  const weeks = eachWeekOfInterval({ start: startDate, end: endDate }, { weekStartsOn: 1 });

  return weeks.map(weekStart => {
    const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: weekStart, end: weekEnd });

    let totalTIR = 0, totalTBR = 0, totalTAR = 0;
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
        totalTIR += metrics.timeInRange.tir;
        totalTBR += metrics.timeInRange.tbr;
        totalTAR += metrics.timeInRange.tar;
        dayCount++;
      }
    });

    return {
      weekNumber: getWeek(weekStart, { weekStartsOn: 1 }),
      year: getYear(weekStart),
      weekLabel: `W${getWeek(weekStart, { weekStartsOn: 1 })}`,
      tir: dayCount > 0 ? Math.round(totalTIR / dayCount) : 0,
      tbr: dayCount > 0 ? Math.round(totalTBR / dayCount) : 0,
      tar: dayCount > 0 ? Math.round(totalTAR / dayCount) : 0,
      startDate: weekStart,
      endDate: weekEnd
    };
  });
}

export function getTIRByDay(readings: GlucoseReading[], weekStart: Date): TIRDayData[] {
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
      tir: metrics.timeInRange.tir,
      tbr: metrics.timeInRange.tbr,
      tar: metrics.timeInRange.tar
    };
  });
}

export function getTIRDetail(readings: GlucoseReading[], date: string): TIRDetail {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);

  const dayReadings = readings.filter(r => {
    const time = new Date(r.timestamp);
    return time >= dayStart && time <= dayEnd;
  });

  const metrics = calculateDailyMetrics(dayReadings, [], date);

  return {
    tir: metrics.timeInRange.tir,
    tbr: metrics.timeInRange.tbr,
    tar: metrics.timeInRange.tar,
    tirHours: metrics.timeInRange.tirHours,
    tbrHours: metrics.timeInRange.tbrHours,
    tarHours: metrics.timeInRange.tarHours,
    tbrEpisodes: metrics.timeInRange.tbrEpisodes,
    tarEpisodes: metrics.timeInRange.tarEpisodes
  };
}
