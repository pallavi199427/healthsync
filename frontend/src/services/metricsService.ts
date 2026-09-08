import { GlucoseReading, Meal } from '../types';
import { format, endOfWeek, eachWeekOfInterval, eachDayOfInterval, getWeek, getYear } from 'date-fns';
import { MEAL_SPIKE_THRESHOLDS, detectMealSpikes } from '../utils/glucoseCalculations';

export interface WeekMetricData {
  weekNumber: number;
  year: number;
  weekLabel: string;
  value: number;
  startDate: Date;
  endDate: Date;
}

export interface DayMetricData {
  date: string;
  dayLabel: string;
  value: number;
  min?: number;
  max?: number;
  additionalInfo?: any;
}

// Calculate NAUC (Nocturnal Area Under Curve) for readings between 22:00-06:00
function calculateNAUC(readings: GlucoseReading[], date: string): number {
  const dayStart = new Date(date);
  dayStart.setHours(22, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setDate(dayEnd.getDate() + 1);
  dayEnd.setHours(6, 0, 0, 0);

  const nocturnalReadings = readings.filter(r => {
    const time = new Date(r.timestamp);
    return time >= dayStart && time <= dayEnd;
  });

  if (nocturnalReadings.length < 2) return 0;

  // Calculate area under curve using trapezoidal rule
  let auc = 0;
  for (let i = 1; i < nocturnalReadings.length; i++) {
    const prev = nocturnalReadings[i - 1];
    const curr = nocturnalReadings[i];
    const timeDiff = (new Date(curr.timestamp).getTime() - new Date(prev.timestamp).getTime()) / (1000 * 60 * 60); // hours
    const avgValue = (prev.value + curr.value) / 2;
    auc += avgValue * timeDiff;
  }

  return Math.round(auc);
}

// Calculate CV% (Coefficient of Variation)
function calculateCV(readings: GlucoseReading[]): number {
  if (readings.length === 0) return 0;

  const values = readings.map(r => r.value);
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
  const stdDev = Math.sqrt(variance);
  const cv = (stdDev / mean) * 100;

  return Math.round(cv * 10) / 10; // Round to 1 decimal
}

// Calculate average meal spike
function calculateMealSpikes(readings: GlucoseReading[], meals: Meal[]): number {
  // If no meals logged, auto-detect from glucose patterns
  if (!meals || meals.length === 0) {
    const detectedSpikes = detectMealSpikes(readings);
    if (detectedSpikes.length === 0) return 0;
    const total = detectedSpikes.reduce((sum, spike) => sum + spike.spike, 0);
    return Math.round(total / detectedSpikes.length);
  }

  let totalSpike = 0;
  let spikeCount = 0;

  meals.forEach(meal => {
    const mealTime = new Date(meal.timestamp);
    const twoHoursLater = new Date(mealTime.getTime() + 2 * 60 * 60 * 1000);

    // Find pre-meal baseline (15 min before meal - standardized with main calculation)
    const fifteenMinBefore = new Date(mealTime.getTime() - 15 * 60 * 1000);
    const preMealReadings = readings.filter(r => {
      const time = new Date(r.timestamp);
      return time >= fifteenMinBefore && time <= mealTime;
    });

    // Find post-meal peak (within 2 hours after meal)
    const postMealReadings = readings.filter(r => {
      const time = new Date(r.timestamp);
      return time > mealTime && time <= twoHoursLater;
    });

    if (preMealReadings.length > 0 && postMealReadings.length > 0) {
      // Use last reading for consistency with main calculation
      const preMealBaseline = preMealReadings[preMealReadings.length - 1].value;
      const postMealPeak = Math.max(...postMealReadings.map(r => r.value));
      const spike = postMealPeak - preMealBaseline;

      // Only count spikes that meet the clinical threshold
      if (spike >= MEAL_SPIKE_THRESHOLDS.MINIMUM_SPIKE) {
        totalSpike += spike;
        spikeCount++;
      }
    }
  });

  return spikeCount > 0 ? Math.round(totalSpike / spikeCount) : 0;
}

export function getMetricByWeek(
  readings: GlucoseReading[],
  meals: Meal[],
  startDate: Date,
  endDate: Date,
  metricType: 'nauc' | 'mealSpikes' | 'cv'
): WeekMetricData[] {
  if (readings.length === 0) return [];

  const weeks = eachWeekOfInterval({ start: startDate, end: endDate }, { weekStartsOn: 1 });

  return weeks.map(weekStart => {
    const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: weekStart, end: weekEnd });

    let totalValue = 0;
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

      const dayMeals = meals.filter(m => {
        const time = new Date(m.timestamp);
        return time >= dayStart && time <= dayEnd;
      });

      if (dayReadings.length > 0) {
        let value = 0;
        if (metricType === 'nauc') {
          value = calculateNAUC(dayReadings, format(day, 'yyyy-MM-dd'));
        } else if (metricType === 'mealSpikes') {
          value = calculateMealSpikes(dayReadings, dayMeals);
        } else if (metricType === 'cv') {
          value = calculateCV(dayReadings);
        }

        totalValue += value;
        dayCount++;
      }
    });

    return {
      weekNumber: getWeek(weekStart, { weekStartsOn: 1 }),
      year: getYear(weekStart),
      weekLabel: `W${getWeek(weekStart, { weekStartsOn: 1 })}`,
      value: dayCount > 0 ? Math.round(totalValue / dayCount) : 0,
      startDate: weekStart,
      endDate: weekEnd
    };
  });
}

export function getMetricByDay(
  readings: GlucoseReading[],
  meals: Meal[],
  weekStart: Date,
  metricType: 'nauc' | 'mealSpikes' | 'cv'
): DayMetricData[] {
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

    const dayMeals = meals.filter(m => {
      const time = new Date(m.timestamp);
      return time >= dayStart && time <= dayEnd;
    });

    let value = 0;
    if (metricType === 'nauc') {
      value = calculateNAUC(dayReadings, format(day, 'yyyy-MM-dd'));
    } else if (metricType === 'mealSpikes') {
      value = calculateMealSpikes(dayReadings, dayMeals);
    } else if (metricType === 'cv') {
      value = calculateCV(dayReadings);
    }

    return {
      date: format(day, 'yyyy-MM-dd'),
      dayLabel: format(day, 'EEE'),
      value: Math.round(value)
    };
  });
}
