// TypeScript interfaces for health metrics API responses and data structures

export type MetricType =
  | 'glucose'
  | 'heart-rate'
  | 'hrv'
  | 'spo2'
  | 'respiratory-rate'
  | 'blood-pressure'
  | 'steps'
  | 'energy'
  | 'distance'
  | 'sleep'
  | 'temperature';

// Base reading interface
export interface BaseReading {
  timestamp: string;
  end_timestamp?: string;
  source: string | null;
  device_id: string | null;
}

// Glucose reading
export interface GlucoseReading extends BaseReading {
  value: number;
  unit: 'mg/dL';
  sensor_serial?: string;
}

// Heart rate reading
export interface HeartRateReading extends BaseReading {
  value: number;
  unit: 'BPM';
}

// HRV reading
export interface HRVReading extends BaseReading {
  value: number;
  unit: 'ms';
}

// SpO2 reading
export interface SpO2Reading extends BaseReading {
  value: number;
  unit: '%';
}

// Respiratory rate reading
export interface RespiratoryRateReading extends BaseReading {
  value: number;
  unit: 'breaths/min';
}

// Blood pressure reading
export interface BloodPressureReading extends BaseReading {
  systolic: number | null;
  diastolic: number | null;
  unit: 'mmHg';
}

// Steps reading
export interface StepsReading extends BaseReading {
  value: number;
  unit: 'steps';
}

// Energy reading
export interface EnergyReading extends BaseReading {
  active_energy: number | null;
  basal_energy: number | null;
  unit: 'kcal';
}

// Distance reading
export interface DistanceReading extends BaseReading {
  value: number;
  unit: 'meters';
}

// Sleep reading
export interface SleepReading extends BaseReading {
  stage: 'deep' | 'light' | 'rem' | 'awake' | string;
}

// Temperature reading
export interface TemperatureReading extends BaseReading {
  value: number;
  unit: '°C';
}

// Sleep summary data (returned by sleep API, camelCased by apiClient's apiFetch)
export interface SleepSummary {
  totalSleepHours?: number;
  sleepBreakdown?: {
    deepHours?: number;
    lightHours?: number;
    remHours?: number;
    awakeHours?: number;
  };
}

// API Response format (consistent across all endpoints; camelCased by apiClient's apiFetch)
export interface HealthMetricResponse<T = any> {
  userId: string;
  startDate: string;
  endDate: string;
  count: number;
  readings: T[];
  summary?: SleepSummary; // Optional summary field (currently only used by sleep endpoint)
}

// Chart data point (generic for all time series charts)
export interface ChartDataPoint {
  timestamp: string;
  [key: string]: any; // Allow dynamic keys for different metrics
}

// Chart series configuration
export interface ChartSeries {
  dataKey: string;
  name: string;
  color: string;
  type?: 'line' | 'area';
  strokeWidth?: number;
}

// Metric value with status
export interface MetricValue {
  value: number | string;
  unit: string;
  trend?: 'up' | 'down' | 'stable';
  status?: 'normal' | 'warning' | 'critical';
}

// Date filter options
export interface DateFilter {
  date?: string; // Single date (YYYY-MM-DD)
  startDate?: string; // Range start
  endDate?: string; // Range end
}

// API request parameters
export interface FetchMetricParams {
  userId: string;
  metricType: MetricType;
  date?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  timezone?: string; // IANA timezone (e.g., "Asia/Kolkata") - auto-detected if not provided
}

// Hook return type
export interface UseHealthMetricsResult<T = any> {
  data: T[];
  summary?: SleepSummary; // Optional summary data (for sleep metrics)
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}
