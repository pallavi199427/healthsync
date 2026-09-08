import { GlucoseReading, Meal } from '../types';

// Glucose thresholds (mg/dL) — single source of truth for frontend.
// Backend mirror: fastapi-backend/src/utils/glucose_metrics_calculator.py GLUCOSE_THRESHOLDS
// Keep both in sync when clinical values change.
export const GLUCOSE_THRESHOLDS = {
  VERY_LOW: 54,
  LOW: 70,
  TARGET_LOW: 70,
  TARGET_HIGH: 180,
  HIGH: 180,
  VERY_HIGH: 250
};

// Meal spike thresholds
export const MEAL_SPIKE_THRESHOLDS = {
  MINIMUM_SPIKE: 70,      // Only count spikes >= 70 mg/dL increase from baseline
  WARNING_THRESHOLD: 100  // Visual warning for spikes >= 100 mg/dL
};

// Time ranges
export const TIME_RANGES = {
  NIGHT_START: 22, // 10 PM
  NIGHT_END: 6,    // 6 AM
  DAY_START: 6,
  DAY_END: 22
};

// Glucose dip episode
export interface GlucoseDip {
  startTime: string;
  endTime: string;
  nadir: number; // Lowest glucose value
  nadirTime: string;
  duration: number; // minutes
  isDayTime: boolean;
}

// Time in range data
export interface TimeInRangeData {
  tbr: number; // percentage
  tir: number;
  tar: number;
  tbrHours: number;
  tirHours: number;
  tarHours: number;
  tbrEpisodes: number;
  tarEpisodes: number;
}

// Meal spike data
export interface MealSpike {
  mealTime: string;
  mealName: string;
  preGlucose: number;
  peakGlucose: number;
  peakTime: string;
  spike: number; // mg/dL increase
  carbs?: number;
}

// Weekly aggregated data
export interface WeeklyMetrics {
  glucoseDips: {
    byDay: Array<{
      date: string;
      dayDips: number;
      nightDips: number;
      total: number;
    }>;
    weeklyTotal: number;
    avgPerDay: number;
  };
  timeInRange: {
    byDay: Array<{
      date: string;
      tbr: number;
      tir: number;
      tar: number;
    }>;
    weeklyAvg: TimeInRangeData;
  };
  avgGlucose: {
    byDay: Array<{
      date: string;
      avg: number;
      min: number;
      max: number;
      stdDev: number;
    }>;
    weeklyAvg: number;
  };
  mealSpikes: {
    byDay: Array<{
      date: string;
      spikes: MealSpike[];
      avgSpike: number;
    }>;
    weeklyAvg: number;
  };
  nauc: {
    byDay: Array<{
      date: string;
      nauc: number;
      avgGlucose: number;
    }>;
    weeklyAvg: number;
  };
}

// Daily aggregated data
export interface DailyMetrics {
  date: string;
  glucoseDips: GlucoseDip[];
  timeInRange: TimeInRangeData;
  avgGlucose: number;
  minGlucose: number;
  maxGlucose: number;
  stdDev: number;
  mealSpikes: MealSpike[];
  nauc: number;
  hourlyAvg: Array<{ hour: number; avg: number }>;
}

// AGP data structure for percentile bands
export interface AGPData {
  timePoints: number[]; // 0-23 hours (or 0-1440 minutes for more granularity)
  median: number[];
  p25: number[]; // 25th percentile
  p75: number[]; // 75th percentile
  p10: number[]; // 10th percentile (or 5th)
  p90: number[]; // 90th percentile (or 95th)
}

/**
 * Detect glucose dip episodes
 * A dip is when glucose falls below threshold for >= 15 minutes
 */
export function detectGlucoseDips(
  readings: GlucoseReading[],
  threshold: number = GLUCOSE_THRESHOLDS.LOW
): GlucoseDip[] {
  const dips: GlucoseDip[] = [];
  let dipStart: GlucoseReading | null = null;
  let dipReadings: GlucoseReading[] = [];

  for (let i = 0; i < readings.length; i++) {
    const reading = readings[i];

    if (reading.value < threshold) {
      if (!dipStart) {
        dipStart = reading;
        dipReadings = [reading];
      } else {
        dipReadings.push(reading);
      }
    } else {
      // End of dip
      if (dipStart && dipReadings.length > 0) {
        const startTime = new Date(dipStart.timestamp);
        const endTime = new Date(reading.timestamp);
        const duration = (endTime.getTime() - startTime.getTime()) / 60000; // minutes

        // Only count if >= 15 minutes
        if (duration >= 15) {
          const nadir = Math.min(...dipReadings.map(r => r.value));
          const nadirReading = dipReadings.find(r => r.value === nadir)!;
          const hour = startTime.getHours();

          dips.push({
            startTime: dipStart.timestamp,
            endTime: reading.timestamp,
            nadir,
            nadirTime: nadirReading.timestamp,
            duration,
            isDayTime: hour >= TIME_RANGES.DAY_START && hour < TIME_RANGES.DAY_END
          });
        }

        dipStart = null;
        dipReadings = [];
      }
    }
  }

  return dips;
}

/**
 * Calculate Time in Range metrics
 */
export function calculateTimeInRange(readings: GlucoseReading[]): TimeInRangeData {
  if (readings.length === 0) {
    return { tbr: 0, tir: 0, tar: 0, tbrHours: 0, tirHours: 0, tarHours: 0, tbrEpisodes: 0, tarEpisodes: 0 };
  }

  let tbrCount = 0;
  let tirCount = 0;
  let tarCount = 0;
  let tbrEpisodes = 0;
  let tarEpisodes = 0;
  let inTbrEpisode = false;
  let inTarEpisode = false;

  readings.forEach(reading => {
    if (reading.value < GLUCOSE_THRESHOLDS.TARGET_LOW) {
      tbrCount++;
      if (!inTbrEpisode) {
        tbrEpisodes++;
        inTbrEpisode = true;
      }
      inTarEpisode = false;
    } else if (reading.value > GLUCOSE_THRESHOLDS.TARGET_HIGH) {
      tarCount++;
      if (!inTarEpisode) {
        tarEpisodes++;
        inTarEpisode = true;
      }
      inTbrEpisode = false;
    } else {
      tirCount++;
      inTbrEpisode = false;
      inTarEpisode = false;
    }
  });

  const total = readings.length;
  const tbr = (tbrCount / total) * 100;
  const tir = (tirCount / total) * 100;
  const tar = (tarCount / total) * 100;

  // Assuming 5-minute intervals
  const intervalHours = 5 / 60;
  const tbrHours = tbrCount * intervalHours;
  const tirHours = tirCount * intervalHours;
  const tarHours = tarCount * intervalHours;

  return {
    tbr: Math.round(tbr * 10) / 10,
    tir: Math.round(tir * 10) / 10,
    tar: Math.round(tar * 10) / 10,
    tbrHours: Math.round(tbrHours * 10) / 10,
    tirHours: Math.round(tirHours * 10) / 10,
    tarHours: Math.round(tarHours * 10) / 10,
    tbrEpisodes,
    tarEpisodes
  };
}

/**
 * Auto-detect meal spikes from glucose patterns (without meal records)
 * Detects significant glucose rises >= 70 mg/dL that likely indicate meals
 */
export function detectMealSpikes(readings: GlucoseReading[]): MealSpike[] {
  if (readings.length < 2) return [];

  const spikes: MealSpike[] = [];
  const sortedReadings = [...readings].sort((a, b) =>
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  // Sliding window to find spikes
  for (let i = 0; i < sortedReadings.length; i++) {
    const currentReading = sortedReadings[i];
    const currentTime = new Date(currentReading.timestamp);

    // Look ahead up to 2 hours for peak
    const twoHoursLater = new Date(currentTime.getTime() + 2 * 60 * 60 * 1000);
    const futureReadings = sortedReadings.filter(r => {
      const time = new Date(r.timestamp);
      return time > currentTime && time <= twoHoursLater;
    });

    if (futureReadings.length === 0) continue;

    // Find peak in next 2 hours
    const peakReading = futureReadings.reduce((max, r) =>
      r.value > max.value ? r : max
    );

    const spike = peakReading.value - currentReading.value;

    // Only count spikes >= 70 mg/dL
    if (spike >= MEAL_SPIKE_THRESHOLDS.MINIMUM_SPIKE) {
      const peakTime = new Date(peakReading.timestamp);
      const estimatedMealTime = currentTime;

      // Check if we already have a spike within 3 hours (avoid duplicates)
      const hasSimilarSpike = spikes.some(existing => {
        const existingTime = new Date(existing.mealTime);
        const timeDiff = Math.abs(estimatedMealTime.getTime() - existingTime.getTime());
        return timeDiff < 3 * 60 * 60 * 1000; // Within 3 hours
      });

      if (!hasSimilarSpike) {
        spikes.push({
          mealTime: estimatedMealTime.toISOString(),
          mealName: 'Detected Meal', // Auto-detected
          preGlucose: currentReading.value,
          peakGlucose: peakReading.value,
          peakTime: peakTime.toISOString(),
          spike: Math.round(spike),
          carbs: undefined // Unknown for auto-detected meals
        });
      }
    }
  }

  return spikes;
}

/**
 * Calculate meal spikes (with meal records)
 * Falls back to auto-detection if no meals provided
 */
export function calculateMealSpikes(
  readings: GlucoseReading[],
  meals: Meal[]
): MealSpike[] {
  // If no meals logged, auto-detect from glucose patterns
  if (!meals || meals.length === 0) {
    return detectMealSpikes(readings);
  }

  const spikes: MealSpike[] = [];

  meals.forEach(meal => {
    const mealTime = new Date(meal.timestamp);
    const twoHoursLater = new Date(mealTime.getTime() + 2 * 60 * 60 * 1000);
    const preWindow = new Date(mealTime.getTime() - 15 * 60 * 1000); // 15 min before

    // Find pre-meal glucose (within 15 min before meal)
    const preReadings = readings.filter(r => {
      const time = new Date(r.timestamp);
      return time >= preWindow && time <= mealTime;
    });

    // Find post-meal readings (up to 2 hours after)
    const postReadings = readings.filter(r => {
      const time = new Date(r.timestamp);
      return time > mealTime && time <= twoHoursLater;
    });

    if (preReadings.length > 0 && postReadings.length > 0) {
      const preGlucose = preReadings[preReadings.length - 1].value;
      const peakReading = postReadings.reduce((max, r) => r.value > max.value ? r : max);
      const spike = peakReading.value - preGlucose;

      // Only include spikes >= 70 mg/dL (clinical threshold)
      if (spike >= MEAL_SPIKE_THRESHOLDS.MINIMUM_SPIKE) {
        spikes.push({
          mealTime: meal.timestamp,
          mealName: meal.name,
          preGlucose,
          peakGlucose: peakReading.value,
          peakTime: peakReading.timestamp,
          spike: Math.round(spike),
          carbs: meal.carbs
        });
      }
    }
  });

  return spikes;
}

/**
 * Calculate Nocturnal AUC (Area Under Curve)
 * Integral of glucose values during night hours
 */
export function calculateNAUC(readings: GlucoseReading[]): number {
  const nightReadings = readings.filter(r => {
    const hour = new Date(r.timestamp).getHours();
    return hour >= TIME_RANGES.NIGHT_START || hour < TIME_RANGES.NIGHT_END;
  });

  if (nightReadings.length === 0) return 0;

  // Calculate area under curve using trapezoidal rule
  let auc = 0;
  for (let i = 1; i < nightReadings.length; i++) {
    const t1 = new Date(nightReadings[i - 1].timestamp).getTime();
    const t2 = new Date(nightReadings[i].timestamp).getTime();
    const dt = (t2 - t1) / (1000 * 60 * 60); // hours

    const y1 = nightReadings[i - 1].value;
    const y2 = nightReadings[i].value;

    auc += (y1 + y2) / 2 * dt;
  }

  return Math.round(auc);
}

/**
 * Calculate daily metrics
 */
export function calculateDailyMetrics(
  readings: GlucoseReading[],
  meals: Meal[],
  date: string
): DailyMetrics {
  const dips = detectGlucoseDips(readings);
  const tir = calculateTimeInRange(readings);
  const spikes = calculateMealSpikes(readings, meals);
  const nauc = calculateNAUC(readings);

  const values = readings.map(r => r.value);
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
  const min = Math.min(...values);
  const max = Math.max(...values);

  // Calculate standard deviation
  const variance = values.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / values.length;
  const stdDev = Math.sqrt(variance);

  // Calculate hourly averages
  const hourlyAvg = [];
  for (let hour = 0; hour < 24; hour++) {
    const hourReadings = readings.filter(r => new Date(r.timestamp).getHours() === hour);
    if (hourReadings.length > 0) {
      const hourAvg = hourReadings.reduce((sum, r) => sum + r.value, 0) / hourReadings.length;
      hourlyAvg.push({ hour, avg: Math.round(hourAvg) });
    }
  }

  return {
    date,
    glucoseDips: dips,
    timeInRange: tir,
    avgGlucose: Math.round(avg),
    minGlucose: min,
    maxGlucose: max,
    stdDev: Math.round(stdDev),
    mealSpikes: spikes,
    nauc,
    hourlyAvg
  };
}

/**
 * NOTE: AGP calculation has been moved to backend for better performance.
 * Use fetchAGPData() from healthMetricsApi.ts instead of calculating client-side.
 *
 * @deprecated Use fetchAGPData() API call instead
 */
