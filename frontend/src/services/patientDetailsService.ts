/**
 * Patient Details Service
 *
 * Purpose: Business logic for patient detail view and data aggregation
 * Used by: PatientDetails.tsx component
 *
 * Responsibilities:
 * - Fetch patient detail data from API
 * - Aggregate and transform patient data for display
 * - Calculate date ranges for different views
 * - Handle data refresh and caching
 */

import { Patient, PatientData, GlucoseReading } from '../types';
import { fetchPatientData } from './realApi'; // Changed from mockApi to realApi
import { logger } from '../utils/logger';

export interface DateRange {
  startDate: string; // ISO format YYYY-MM-DD
  endDate: string;   // ISO format YYYY-MM-DD
  label: string;     // Human-readable label
}

export interface PatientDataOptions {
  dateRange?: DateRange;
  includeToday?: boolean;
}

/**
 * Predefined date ranges for common use cases
 */
export const DATE_RANGES = {
  LAST_7_DAYS: (): DateRange => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 7);
    return {
      startDate: start.toISOString().split('T')[0],
      endDate: end.toISOString().split('T')[0],
      label: 'Last 7 Days'
    };
  },

  LAST_14_DAYS: (): DateRange => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 14);
    return {
      startDate: start.toISOString().split('T')[0],
      endDate: end.toISOString().split('T')[0],
      label: 'Last 14 Days'
    };
  },

  LAST_30_DAYS: (): DateRange => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 30);
    return {
      startDate: start.toISOString().split('T')[0],
      endDate: end.toISOString().split('T')[0],
      label: 'Last 30 Days'
    };
  },

  LAST_90_DAYS: (): DateRange => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 90);
    return {
      startDate: start.toISOString().split('T')[0],
      endDate: end.toISOString().split('T')[0],
      label: 'Last 90 Days'
    };
  },

  CUSTOM: (startDate: Date, endDate: Date): DateRange => ({
    startDate: startDate.toISOString().split('T')[0],
    endDate: endDate.toISOString().split('T')[0],
    label: 'Custom Range'
  })
};

/**
 * Fetch patient detail data for specified date range
 */
export async function getPatientDetails(
  patient: Patient,
  authToken: string,
  options: PatientDataOptions = {}
): Promise<PatientData> {
  try {
    // Default to last 30 days if no range specified
    const dateRange = options.dateRange || DATE_RANGES.LAST_30_DAYS();

    const data = await fetchPatientData(
      patient.id,
      dateRange.startDate,
      dateRange.endDate,
      authToken
    );

    return data;
  } catch (error) {
    logger.error('Failed to fetch patient details:', error);
    throw new Error(`Unable to load data for ${patient.name}. Please try again.`);
  }
}

/**
 * Refresh patient data (clears cache and refetches)
 */
export async function refreshPatientData(
  patient: Patient,
  authToken: string,
  dateRange: DateRange
): Promise<PatientData> {
  // In production, this would clear cache and force refetch
  // For now, just fetch again
  return getPatientDetails(patient, authToken, { dateRange });
}

/**
 * Get data quality metrics
 */
export interface DataQualityMetrics {
  totalReadings: number;
  readingsPerDay: number;
  dataCompleteness: number; // 0-100 percentage
  hasGaps: boolean;
  largestGapHours: number;
  lastReadingTime: Date;
}

export function calculateDataQuality(
  readings: GlucoseReading[],
  dateRange: DateRange | { start: string; end: string }
): DataQualityMetrics {
  if (readings.length === 0) {
    return {
      totalReadings: 0,
      readingsPerDay: 0,
      dataCompleteness: 0,
      hasGaps: false,
      largestGapHours: 0,
      lastReadingTime: new Date()
    };
  }

  // Handle both DateRange and PatientData.dateRange formats
  const startStr = 'startDate' in dateRange ? dateRange.startDate : dateRange.start;
  const endStr = 'endDate' in dateRange ? dateRange.endDate : dateRange.end;

  const start = new Date(startStr);
  const end = new Date(endStr);
  const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));

  // Sort readings by timestamp
  const sorted = [...readings].sort((a, b) =>
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  // Find largest gap
  let largestGapHours = 0;
  for (let i = 1; i < sorted.length; i++) {
    const gap = new Date(sorted[i].timestamp).getTime() - new Date(sorted[i - 1].timestamp).getTime();
    const gapHours = gap / (1000 * 60 * 60);
    if (gapHours > largestGapHours) {
      largestGapHours = gapHours;
    }
  }

  // Expected readings: 1 every 5 minutes for CGM = 288 per day
  const expectedReadings = totalDays * 288;
  const dataCompleteness = Math.min(100, (readings.length / expectedReadings) * 100);

  return {
    totalReadings: readings.length,
    readingsPerDay: readings.length / totalDays,
    dataCompleteness: Math.round(dataCompleteness * 10) / 10,
    hasGaps: largestGapHours > 3, // Gap larger than 3 hours
    largestGapHours: Math.round(largestGapHours * 10) / 10,
    lastReadingTime: new Date(sorted[sorted.length - 1].timestamp)
  };
}

/**
 * Validate if patient has sufficient data for analysis
 */
export interface DataValidation {
  isValid: boolean;
  issues: string[];
  warnings: string[];
}

export function validatePatientData(
  data: PatientData,
  minimumDays: number = 7
): DataValidation {
  const issues: string[] = [];
  const warnings: string[] = [];

  // Check if enough data
  if (data.glucoseReadings.length === 0) {
    issues.push('No glucose readings available');
  }

  // Check date range
  const start = new Date(data.dateRange.start);
  const end = new Date(data.dateRange.end);
  const days = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);

  if (days < minimumDays) {
    warnings.push(`Only ${Math.round(days)} days of data available. ${minimumDays} days recommended for accurate analysis.`);
  }

  // Check data quality
  const quality = calculateDataQuality(data.glucoseReadings, data.dateRange);

  if (quality.dataCompleteness < 70) {
    warnings.push(`Data completeness is ${quality.dataCompleteness}%. 70% or higher recommended.`);
  }

  if (quality.hasGaps) {
    warnings.push(`Largest data gap is ${quality.largestGapHours} hours. This may affect analysis accuracy.`);
  }

  return {
    isValid: issues.length === 0,
    issues,
    warnings
  };
}

/**
 * Get summary statistics for quick overview
 */
export interface PatientSummary {
  patientName: string;
  patientId: string;
  dateRange: DateRange;
  totalReadings: number;
  avgGlucose: number;
  timeInRange: number; // percentage 70-180 mg/dL
  criticalLowCount: number; // < 54 mg/dL
  highCount: number; // > 180 mg/dL
  dataQuality: DataQualityMetrics;
}

export function getPatientSummary(
  patient: Patient,
  data: PatientData,
  dateRange: DateRange
): PatientSummary {
  const quality = calculateDataQuality(data.glucoseReadings, dateRange);

  // Calculate basic metrics
  const avgGlucose = data.glucoseReadings.length > 0
    ? data.glucoseReadings.reduce((sum, r) => sum + r.value, 0) / data.glucoseReadings.length
    : 0;

  const inRange = data.glucoseReadings.filter(r => r.value >= 70 && r.value <= 180).length;
  const timeInRange = data.glucoseReadings.length > 0
    ? (inRange / data.glucoseReadings.length) * 100
    : 0;

  const criticalLowCount = data.glucoseReadings.filter(r => r.value < 54).length;
  const highCount = data.glucoseReadings.filter(r => r.value > 180).length;

  return {
    patientName: patient.name,
    patientId: patient.id,
    dateRange,
    totalReadings: data.glucoseReadings.length,
    avgGlucose: Math.round(avgGlucose),
    timeInRange: Math.round(timeInRange * 10) / 10,
    criticalLowCount,
    highCount,
    dataQuality: quality
  };
}
