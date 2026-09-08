import { Patient, PatientData } from '../types';
import { PATIENT_API_URL, BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { fetchGlucoseData, fetchBatchGlucoseData, fetchStepsData, fetchHeartRateData, fetchSleepData } from './healthMetricsApi';
import { getTodayInUserTimezone } from '../utils/timezone';
import { apiFetch } from './apiClient';
import { logger } from '../utils/logger';

// Use dynamic API URL configuration
// PATIENT_API_URL and BACKEND_API_URL are now imported from apiConfig

// Interface for the minimal patient data from the API
interface ApiPatient {
  id: number;
  name: string;
  age: number | null;
  dateOfBirth: string | null;
  isDiabetic?: number;
  diabeticDuration?: string;
  isOnInsulin?: number;
  isOnMedication?: number;
  assignedDoctorId?: number | null;
  assignedDoctorName?: string | null;
  assignedDhaId?: number | null;
  assignedDhaName?: string | null;
}

// Simulate network delay (optional, for UX consistency)
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Maps database device_type to frontend platform enum
 * @param deviceType - Device type from database (e.g., "iOS", "Android", "Web")
 * @returns Platform enum value ('ios' | 'android' | 'web')
 */
function mapDeviceTypeToPlatform(deviceType?: string): 'web' | 'ios' | 'android' {
  if (!deviceType) {
    logger.log('[VoIP] No deviceType provided, defaulting to web');
    return 'web';
  }

  const normalized = deviceType.toLowerCase();
  let platform: 'web' | 'ios' | 'android';

  if (normalized === 'ios' || normalized === 'iphone' || normalized === 'ipad') {
    platform = 'ios';
  } else if (normalized === 'android') {
    platform = 'android';
  } else {
    platform = 'web';
  }

  logger.log(`[VoIP] Mapped deviceType "${deviceType}" → platform "${platform}"`);
  return platform;
}

/**
 * Calculate age from date of birth
 * Returns null if DOB is invalid or null
 */
function calculateAgeFromDOB(dobString: string | null): number | null {
  if (!dobString) return null;

  try {
    const dob = new Date(dobString);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();

    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age--;
    }

    return age;
  } catch {
    return null;
  }
}

/**
 * Fetch real glucose metrics for a patient from the health API
 * Uses the dedicated glucose endpoint to get actual CGM readings
 */
async function fetchPatientGlucoseMetrics(patientId: string): Promise<{
  latestGlucose?: number;
  timeInRange?: number;
  lastSync?: string;
}> {
  try {
    // Get today's date in user's local timezone (not UTC)
    // Critical: IST user at 2:00 AM should get "today" data, not "yesterday" in UTC
    const dateStr = getTodayInUserTimezone();

    // Use fetchGlucoseData which handles timezone automatically
    // This ensures IST users (and all timezone users) see correct data
    const glucoseData = await fetchGlucoseData({
      userId: patientId,
      date: dateStr,
      limit: 300
    });

    if (!glucoseData.readings || glucoseData.readings.length === 0) {
      // No glucose readings for today
      return {};
    }

    // Get latest glucose value
    const readings = glucoseData.readings;
    const latestReading = readings[readings.length - 1];
    const latestGlucose = latestReading.value;
    const lastSync = latestReading.timestamp;

    // Calculate TIR (Time In Range: 70-180 mg/dL)
    const inRangeCount = readings.filter(r => r.value >= 70 && r.value <= 180).length;
    const timeInRange = Math.round((inRangeCount / readings.length) * 100);

    return {
      latestGlucose,
      timeInRange,
      lastSync
    };
  } catch (error) {
    logger.error(`Error fetching glucose for patient ${patientId}:`, error);
    return {};
  }
}

/**
 * Fetch fitness band data for a patient (steps, heart rate, sleep)
 * Returns basic activity/health metrics from wearable devices
 */
async function fetchPatientBandMetrics(patientId: string): Promise<{
  steps?: number;
  heartRate?: number;
  sleepHours?: number;
  lastSync?: string;
}> {
  try {
    const dateStr = getTodayInUserTimezone();

    // Fetch steps, heart rate, and sleep data in parallel
    const [stepsData, heartRateData, sleepData] = await Promise.allSettled([
      fetchStepsData({ userId: patientId, date: dateStr, limit: 100 }),
      fetchHeartRateData({ userId: patientId, date: dateStr, limit: 100 }),
      fetchSleepData({ userId: patientId, date: dateStr, limit: 10 })
    ]);

    let latestSteps: number | undefined;
    let latestHeartRate: number | undefined;
    let sleepHours: number | undefined;
    let lastSync: string | undefined;

    // Process steps data
    if (stepsData.status === 'fulfilled' && stepsData.value.readings?.length > 0) {
      const readings = stepsData.value.readings;
      latestSteps = readings[readings.length - 1].value;
      lastSync = readings[readings.length - 1].timestamp;
    }

    // Process heart rate data
    if (heartRateData.status === 'fulfilled' && heartRateData.value.readings?.length > 0) {
      const readings = heartRateData.value.readings;
      latestHeartRate = readings[readings.length - 1].value;
      if (!lastSync || readings[readings.length - 1].timestamp > lastSync) {
        lastSync = readings[readings.length - 1].timestamp;
      }
    }

    // Process sleep data
    if (sleepData.status === 'fulfilled' && sleepData.value.readings?.length > 0) {
      const readings = sleepData.value.readings;
      // Sum up sleep duration in hours
      const totalMinutes = readings.reduce((sum: number, r: any) => sum + (r.duration || 0), 0);
      sleepHours = Math.round((totalMinutes / 60) * 10) / 10; // Round to 1 decimal
      if (!lastSync || readings[readings.length - 1].timestamp > lastSync) {
        lastSync = readings[readings.length - 1].timestamp;
      }
    }

    // Return metrics only if we have at least one data point
    if (latestSteps || latestHeartRate || sleepHours) {
      return {
        steps: latestSteps,
        heartRate: latestHeartRate,
        sleepHours,
        lastSync
      };
    }

    return {};
  } catch (error) {
    logger.error(`Error fetching band metrics for patient ${patientId}:`, error);
    return {};
  }
}

/**
 * Convert minimal API patient data to full Patient type with default values
 */
async function adaptApiPatientToPatient(
  apiPatient: ApiPatient,
  glucoseMetrics?: {
    latestGlucose?: number;
    timeInRange?: number;
    lastSync?: string;
  },
  bandMetrics?: {
    steps?: number;
    heartRate?: number;
    sleepHours?: number;
    lastSync?: string;
  },
  journeyData?: Patient['journey']
): Promise<Patient> {
  const now = new Date();
  const patientId = String(apiPatient.id);

  // Check what type of data is available
  const hasGlucoseData = glucoseMetrics && (glucoseMetrics.timeInRange !== undefined || glucoseMetrics.latestGlucose !== undefined);
  const hasBandData = bandMetrics && (bandMetrics.steps !== undefined || bandMetrics.heartRate !== undefined || bandMetrics.sleepHours !== undefined);

  // Determine status message based on data availability
  let statusMessage = 'No health data available';
  let statusCategory: 'urgent' | 'needs_review' | 'stable' = 'stable';
  let statusPriority = 10; // Low priority by default
  let devices: string[] = [];

  // Priority 1: Handle glucose data (critical for diabetes patients)
  if (hasGlucoseData) {
    devices.push('CGM');

    if (glucoseMetrics!.latestGlucose !== undefined && glucoseMetrics!.latestGlucose > 250) {
      statusMessage = `Critical High: ${glucoseMetrics!.latestGlucose} mg/dL`;
      statusCategory = 'urgent';
      statusPriority = 1;
    } else if (glucoseMetrics!.latestGlucose !== undefined && glucoseMetrics!.latestGlucose < 70) {
      statusMessage = `Critical Low: ${glucoseMetrics!.latestGlucose} mg/dL`;
      statusCategory = 'urgent';
      statusPriority = 1;
    } else if (glucoseMetrics!.timeInRange !== undefined && glucoseMetrics!.timeInRange < 60) {
      statusMessage = `Action needed: Low TIR ${glucoseMetrics!.timeInRange}%`;
      statusCategory = 'needs_review';
      statusPriority = 3;
    } else if (glucoseMetrics!.timeInRange !== undefined) {
      statusMessage = `Glucose TIR: ${glucoseMetrics!.timeInRange}%`;
      statusCategory = 'stable';
      statusPriority = 6;
    } else {
      statusMessage = 'Glucose monitoring in range';
      statusCategory = 'stable';
      statusPriority = 6;
    }
  }
  // Priority 2: If no glucose data, check band data
  else if (hasBandData) {
    devices.push('Fitness Band');

    const metrics: string[] = [];
    if (bandMetrics!.steps !== undefined) {
      metrics.push(`${bandMetrics!.steps} steps`);
    }
    if (bandMetrics!.heartRate !== undefined) {
      metrics.push(`HR: ${bandMetrics!.heartRate} bpm`);
    }
    if (bandMetrics!.sleepHours !== undefined) {
      metrics.push(`Sleep: ${bandMetrics!.sleepHours}h`);
    }

    statusMessage = metrics.length > 0 ? metrics.join(', ') : 'Activity data synced';
    statusCategory = 'stable';
    statusPriority = 8; // Lower priority than glucose patients
  }

  // Calculate alerts based on actual glucose data only
  let criticalAlerts = 0;
  let warningAlerts = 0;

  if (hasGlucoseData && glucoseMetrics!.latestGlucose !== undefined) {
    if (glucoseMetrics!.latestGlucose > 300 || glucoseMetrics!.latestGlucose < 54) {
      criticalAlerts = 1;
    } else if (glucoseMetrics!.latestGlucose > 250 || glucoseMetrics!.latestGlucose < 70) {
      warningAlerts = 1;
    }
  }

  // Determine last sync from either glucose or band data
  let lastSync = '';
  let daysSinceLastSync = 0;

  if (hasGlucoseData && glucoseMetrics?.lastSync) {
    lastSync = glucoseMetrics.lastSync;
  } else if (hasBandData && bandMetrics?.lastSync) {
    lastSync = bandMetrics.lastSync;
  }

  if (lastSync) {
    const lastSyncDate = new Date(lastSync);
    const diffMs = now.getTime() - lastSyncDate.getTime();
    daysSinceLastSync = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  }

  return {
    id: patientId,
    name: apiPatient.name,
    age: apiPatient.age ?? calculateAgeFromDOB(apiPatient.dateOfBirth) ?? 45,
    dateOfBirth: apiPatient.dateOfBirth ?? new Date(1979, 0, 1).toISOString(),
    lastSync,
    alerts: {
      critical: criticalAlerts,
      warning: warningAlerts
    },
    devices,
    appointments: [],
    status: {
      category: statusCategory,
      trend: 'stable', // Don't fake trend data
      lastReview: '', // Empty string if no review data
      nextAction: statusMessage,
      priority: statusPriority
    },
    timeInRange: glucoseMetrics?.timeInRange, // undefined if no data
    glucoseVariability: undefined, // Don't fake variability
    latestGlucose: glucoseMetrics?.latestGlucose, // undefined if no data
    daysSinceLastSync,
    isDiabetic: apiPatient.isDiabetic,
    diabeticDuration: apiPatient.diabeticDuration,
    isOnInsulin: apiPatient.isOnInsulin,
    isOnMedication: apiPatient.isOnMedication,
    programEnrollment: undefined,
    medicationReview: undefined,
    journey: journeyData,
    assignedDoctorId: apiPatient.assignedDoctorId ?? null,
    assignedDoctorName: apiPatient.assignedDoctorName ?? null,
    assignedDhaId: apiPatient.assignedDhaId ?? null,
    assignedDhaName: apiPatient.assignedDhaName ?? null,
  };
}

/**
 * Fetch patients from the real API
 */
export async function fetchPatients(_userId: string, _authToken: string): Promise<Patient[]> {
  try {
    await delay(300); // Simulate network latency for UX consistency

    const apiPatients = await apiFetch<ApiPatient[]>(apiUrl(PATIENT_API_URL, '/dashboard/patients'));

    // Get today's date for batch glucose fetching
    const dateStr = getTodayInUserTimezone();

    // Fetch glucose metrics for all patients in a SINGLE batch request
    logger.log('📊 Batch fetching glucose metrics for', apiPatients.length, 'patients...');

    const patientIds = apiPatients.map(p => String(p.id));
    let batchGlucoseData: Record<string, any> = {};

    try {
      batchGlucoseData = await fetchBatchGlucoseData(patientIds, {
        date: dateStr,
        limit: 300
      });
      logger.log('✅ Batch glucose data loaded for', Object.keys(batchGlucoseData).length, 'patients');
    } catch (error) {
      logger.error('❌ Batch glucose fetch failed, falling back to individual requests:', error);

      // Fallback to individual requests if batch fails
      const glucoseMetricsPromises = apiPatients.map(patient =>
        fetchPatientGlucoseMetrics(String(patient.id))
      );
      const glucoseMetricsResults = await Promise.allSettled(glucoseMetricsPromises);

      // Convert results to batch format
      apiPatients.forEach((patient, index) => {
        const result = glucoseMetricsResults[index];
        if (result.status === 'fulfilled') {
          const patientId = String(patient.id);
          // Mock the batch response format
          const metrics = result.value;
          if (metrics.latestGlucose || metrics.timeInRange) {
            batchGlucoseData[patientId] = {
              readings: [{
                value: metrics.latestGlucose,
                timestamp: metrics.lastSync
              }],
              count: 1
            };
          }
        }
      });
    }

    // Fetch band metrics for patients who don't have glucose data
    // This ensures we show activity data for non-diabetic patients
    logger.log('🏃 Fetching band metrics for patients without glucose data...');

    const patientsWithoutGlucose = patientIds.filter(id => !batchGlucoseData[id] || !batchGlucoseData[id].readings?.length);
    const bandMetricsPromises = patientsWithoutGlucose.map(patientId =>
      fetchPatientBandMetrics(patientId).catch(err => {
        logger.warn(`Failed to fetch band metrics for patient ${patientId}:`, err);
        return {};
      })
    );
    const bandMetricsResults = await Promise.all(bandMetricsPromises);

    // Create a map of band metrics
    const bandMetricsMap: Record<string, any> = {};
    patientsWithoutGlucose.forEach((patientId, index) => {
      const metrics = bandMetricsResults[index];
      if (metrics && typeof metrics === 'object' && Object.keys(metrics).length > 0) {
        bandMetricsMap[patientId] = metrics;
      }
    });

    logger.log('✅ Band metrics loaded for', Object.keys(bandMetricsMap).length, 'patients');

    // Fetch journey milestones for all patients in ONE batched call instead of one
    // request per patient (was N+1 — see /v1/users/batch/journey, mirrors the
    // batch-glucose pattern above).
    const journeyMap: Record<string, Patient['journey']> = {};
    try {
      const batchJourneyData = await apiFetch<Record<string, any>>(
        apiUrl(BACKEND_API_URL, `/users/batch/journey?user_ids=${apiPatients.map(p => p.id).join(',')}`)
      );
      for (const [patientId, data] of Object.entries(batchJourneyData)) {
        journeyMap[patientId] = {
          currentMilestoneKey: data.currentMilestoneId ?? null,
          milestones: (data.milestones ?? []).map((m: any) => ({
            milestoneKey: m.milestone_key,
            title: m.title,
            kind: m.kind,
            phase: m.phase ?? 'onboarding',
            status: m.status,
            sortOrder: m.sort_order ?? m.order ?? 0,
            meta: m.meta ?? {},
            completedAt: m.completed_at ?? null,
          })),
        };
      }
    } catch (err) {
      logger.warn('Failed to batch-fetch journey data:', err);
    }

    // Convert API patients to full Patient type with glucose and band data
    const patientsPromises = apiPatients.map(async (apiPatient) => {
      const patientId = String(apiPatient.id);
      const glucoseData = batchGlucoseData[patientId];

      let glucoseMetrics = {};
      if (glucoseData?.readings && glucoseData.readings.length > 0) {
        const readings = glucoseData.readings;
        const latestReading = readings[readings.length - 1];

        // Calculate TIR (Time In Range: 70-180 mg/dL)
        const inRangeCount = readings.filter((r: any) => r.value >= 70 && r.value <= 180).length;
        const timeInRange = Math.round((inRangeCount / readings.length) * 100);

        glucoseMetrics = {
          latestGlucose: latestReading.value,
          timeInRange,
          lastSync: latestReading.timestamp
        };
      }

      // Get band metrics if available
      const bandMetrics = bandMetricsMap[patientId];

      return await adaptApiPatientToPatient(apiPatient, glucoseMetrics, bandMetrics, journeyMap[patientId]);
    });

    const patients = await Promise.all(patientsPromises);

    const glucosePatients = patients.filter(p => p.devices.includes('CGM')).length;
    const bandPatients = patients.filter(p => p.devices.includes('Fitness Band')).length;
    const noDataPatients = patients.filter(p => p.devices.length === 0).length;

    logger.log(`✅ Successfully loaded ${patients.length} patients:`);
    logger.log(`   - ${glucosePatients} with glucose data (CGM)`);
    logger.log(`   - ${bandPatients} with band data only`);
    logger.log(`   - ${noDataPatients} with no health data`);

    return patients;
  } catch (error) {
    logger.error('Failed to fetch patients from API:', error);
    throw new Error('Unable to load patient list from server. Please check your connection.');
  }
}

/**
 * Fetch patient detailed data from multiple API sources
 * Phase 1: Patient info from patient-app-postgres + CGM from FastAPI
 */
export async function fetchPatientData(
  patientId: string,
  startDate: string,
  endDate: string,
  _authToken: string
): Promise<PatientData> {
  try {
    await delay(300);

    // Fetch patient info from patient-app-postgres API
    const patientInfo = await apiFetch<any>(apiUrl(PATIENT_API_URL, `/dashboard/patient-info/${patientId}`));

    // Fetch glucose (CGM) data from health API on port 8000 for AGP Chart (last 30 days)
    // Timezone is auto-detected by healthMetricsApi
    let glucoseReadings: any[] = [];
    try {
      const glucoseData = await fetchGlucoseData({
        userId: patientId,
        startDate,
        endDate,
        // timezone will be auto-detected by healthMetricsApi
      });

      // Transform health API format to chart format
      // Health API: { timestamp, value, unit, sensor_serial, source, device_id }
      // Chart expects: { timestamp, value, source: 'CGM', calibrated: boolean }
      glucoseReadings = (glucoseData.readings || []).map((reading: any) => ({
        timestamp: reading.timestamp,
        value: reading.value,
        source: 'CGM' as const,
        calibrated: true
      }));

      logger.log(`✅ Loaded ${glucoseReadings.length} glucose readings for AGP Chart (${startDate} to ${endDate})`);
    } catch (glucoseError) {
      logger.error('❌ Failed to fetch glucose data for AGP:', glucoseError);
      // Continue with empty glucose readings rather than failing entirely
    }

    // Calculate age if we have DOB
    const age = patientInfo.age || (patientInfo.dateOfBirth ?
      Math.floor((new Date().getTime() - new Date(patientInfo.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000)) :
      45);

    // Build the Patient object
    const patient: Patient = {
      id: patientInfo.id,
      name: patientInfo.name,
      age,
      dateOfBirth: patientInfo.dateOfBirth || new Date().toISOString(),
      lastSync: new Date().toISOString(),
      alerts: { critical: 0, warning: 0 },
      devices: patientInfo.isDiabetic ? ['CGM'] : [],
      appointments: [],
      status: {
        category: 'stable',
        trend: 'stable',
        lastReview: new Date().toISOString(),
        priority: 5
      },
      daysSinceLastSync: 0,
      // Additional fields from patient info
      pushToken: patientInfo.callToken,  // Use call_token for VoIP calls (not push_token)
      platform: mapDeviceTypeToPlatform(patientInfo.deviceType),
      bundleId: mapDeviceTypeToPlatform(patientInfo.deviceType) === 'ios'
        ? 'com.revival.revival365'
        : undefined
    };

    logger.log(`[VoIP] Patient ${patient.id} loaded with platform: ${patient.platform}, callToken: ${patient.pushToken?.substring(0, 20)}..., bundleId: ${patient.bundleId || 'none'}`);

    // Return PatientData structure
    return {
      patient,
      dateRange: {
        start: startDate,
        end: endDate
      },
      glucoseReadings, // Now fetched from health API with timezone support
      meals: [], // Phase 2: Will add later
      vitals: [], // Phase 2: Will add later
      activities: [], // Phase 2: Will add later
      insulinDoses: [], // Phase 2: Will add later
      aggregates: {
        fbs: { average: 0, count: 0, change: 0 },
        agp: {
          median: 0,
          p10: 0,
          p25: 0,
          p75: 0,
          p90: 0,
          variability: 0
        }
      }
    };
  } catch (error) {
    logger.error('Failed to fetch patient data:', error);
    throw new Error('Unable to load patient data from server. Please check your connection.');
  }
}
/**
 * Fetch nutrition meals from FastAPI
 */
export async function fetchNutritionMeals(
  userId: string,
  date: number, // YYYYMMDD format
  _authToken: string
): Promise<any> {
  return apiFetch<any>(apiUrl(BACKEND_API_URL, `/nutrition/meals?user_id=${userId}&date=${date}`), {
    method: 'GET',
  });
}
