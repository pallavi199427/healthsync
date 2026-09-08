// TypeScript interfaces from specification


export interface Appointment {
  id: string;
  date: string; // ISO 8601
  type: 'consultation' | 'follow_up' | 'lab_review' | 'emergency';
  status: 'scheduled' | 'completed' | 'cancelled' | 'overdue';
  notes?: string;
}

export interface MedicationReview {
  id: string;
  date: string; // ISO 8601
  status: 'pending' | 'completed' | 'adjustment_needed';
  reason: 'routine' | 'side_effects' | 'non_response' | 'dose_adjustment';
  priority: 'low' | 'medium' | 'high';
  notes?: string;
}

export interface ProgramEnrollment {
  programId: string;
  programName: 'reversal_protocol' | 'prevention' | 'maintenance' | 'intensive_management';
  enrollmentDate: string; // ISO 8601
  status: 'active' | 'completed' | 'paused';
  phaseWeek?: number; // Week in program (e.g., week 1-12 of reversal)
}

export interface PatientStatus {
  category: 'urgent' | 'needs_review' | 'medication_review' | 'reversal_program' | 'stable';
  trend: 'improving' | 'stable' | 'declining';
  lastReview: string; // ISO 8601
  nextAction?: string; // Human-readable next action
  priority: number; // 1-5, 1 being highest priority
}

export interface Patient {
  id: string;
  name: string;
  age: number;
  dateOfBirth: string; // ISO 8601
  lastSync: string; // ISO 8601
  alerts: {
    critical: number;
    warning: number;
  };
  devices: string[]; // ["CGM", "Fitness Band"]

  // Enhanced fields for world-class dashboard
  appointments: Appointment[];
  medicationReview?: MedicationReview;
  programEnrollment?: ProgramEnrollment;
  status: PatientStatus;

  // Clinical metrics (populated from latest data)
  latestGlucose?: number; // mg/dL
  timeInRange?: number; // percentage
  glucoseVariability?: number; // CV%
  daysSinceLastSync: number;

  // Diabetes-related fields (from user_profiles)
  isDiabetic?: number; // 0=no, 1=yes
  diabeticDuration?: string; // How long person is diabetic
  isOnInsulin?: number; // 0=no, 1=yes
  isOnMedication?: number; // 0=no, 1=yes

  // Clinical Phenotyping Engine variables 
  clinicalPhenotype?: 'standard_adult' | 'frail_elderly' | 'gestational' | 'aggressive_t2d' | string;
  targetThresholds?: {
    tir_target?: number;
    tbr_target?: number;
    cv_target?: number;
    hba1c_target?: number;
    range_high?: number;
    range_low?: number;
  };

  // Video call fields (for push notifications)
  pushToken?: string; // FCM/APNS token
  platform?: 'web' | 'ios' | 'android';
  bundleId?: string; // iOS bundle ID for VoIP push

  // Patient journey — sourced from journey_milestones table
  journey?: {
    currentMilestoneKey: string | null;
    milestones: JourneyMilestone[];
  };

  // Doctor/DHA assignment (program_admin only)
  assignedDoctorId?: number | null;
  assignedDoctorName?: string | null;
  assignedDhaId?: number | null;
  assignedDhaName?: string | null;
}

export interface JourneyMilestone {
  milestoneKey: string;
  title: string;
  kind: string;
  phase: 'onboarding' | 'lab' | 'labprep' | 'monitoring';
  status: 'LOCKED' | 'ACTION_REQUIRED' | 'IN_PROGRESS' | 'COMPLETED';
  sortOrder: number;
  meta: Record<string, any>;
  completedAt: string | null;
}

export interface GlucoseReading {
  timestamp: string; // ISO 8601
  value: number; // mg/dL
  source: 'CGM' | 'Meter';
  calibrated: boolean;
}

export interface Meal {
  timestamp: string;
  name: string;
  carbs?: number; // grams
  protein?: number;
  fat?: number;
  insulin?: number; // units
  notes?: string;
}

export interface Activity {
  timestamp: string;
  type: string;
  duration: number; // minutes
  intensity: 'light' | 'moderate' | 'vigorous';
}

export interface InsulinDose {
  timestamp: string;
  type: 'rapid' | 'long_acting';
  units: number;
  medication: string;
}

export interface SleepEvent {
  timestamp: string; // Start time
  endTime: string; // End time
  duration: number; // minutes
  quality: 'poor' | 'fair' | 'good' | 'excellent';
  stages?: {
    deep: number; // minutes
    light: number;
    rem: number;
    awake: number;
  };
}

export interface StressEvent {
  timestamp: string;
  level: 'low' | 'medium' | 'high';
  trigger?: string;
  duration?: number; // minutes
  notes?: string;
}

// Union type for all contextual events
export type ContextualEvent =
  | { type: 'meal'; data: Meal }
  | { type: 'medication'; data: InsulinDose }
  | { type: 'activity'; data: Activity }
  | { type: 'sleep'; data: SleepEvent }
  | { type: 'stress'; data: StressEvent };

export interface VitalReading {
  timestamp: string;
  type: 'blood_pressure' | 'heart_rate' | 'temperature' | 'spo2';
  value: number | { systolic: number; diastolic: number };
  unit: string;
}

export interface PatientData {
  patient: Patient;
  dateRange: {
    start: string; // ISO 8601
    end: string;
  };
  glucoseReadings: GlucoseReading[];
  meals: Meal[];
  vitals: VitalReading[];
  activities: Activity[];
  insulinDoses: InsulinDose[];
  aggregates: {
    fbs: {
      average: number;
      count: number;
      change: number; // percentage
    };
    agp: {
      median: number;
      p10: number;
      p25: number;
      p75: number;
      p90: number;
      variability: number; // CV%
    };
  };
}

export interface DashboardConfig {
  userId: string;
  userName: string; // Doctor/coach name for push notifications
  userEmail: string;
  role: 'health_coach' | 'doctor' | 'dha_admin' | 'program_admin' | 'technical_admin';
  authToken: string;
  staffId: number;
}

// ── Schedule / Availability ──────────────────────────────────────────────────

export interface TimeSlot {
  id: string;
  start: string; // "HH:MM"
  end: string;   // "HH:MM"
}

export interface DaySchedule {
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  enabled: boolean;
  slots: TimeSlot[];
}

export interface LeaveEntry {
  id: string;
  from: string;     // "YYYY-MM-DD"
  to: string;       // "YYYY-MM-DD"
  reason?: string;
}

export interface WeeklySchedule {
  userId: string;
  updatedAt: string;
  days: DaySchedule[];
  leaves: LeaveEntry[];
}

export interface PhaseHistoryEntry {
  fromPhase: number | null;
  toPhase: number;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  changedBy: string;
  score: number | null;
  notes: string | null;
  changedAt: string | null;
}

export interface PhaseResponse {
  userId: number;
  currentPhase: 1 | 2 | 3 | 4;
  phaseStatus: 'AWAITING_DATA' | 'ON_TRACK' | 'FAST_TRACK' | 'LAGGING' | 'STALLED' | 'CRITERIA_MET';
  dataTier: 'COLD_START' | 'PARTIAL' | 'EVALUABLE' | 'RICHLY_MONITORED';
  cgmDaysAvailable: number;
  reversalScore: number;
  scoreBreakdown: Record<string, number>;
  daysInPhase: number;
  daysRemaining: number | null;
  phaseStartedAt: string | null;
  phaseDeadlineAt: string | null;
  lastLabHba1c: number | null;
  lastLabHba1cDate: string | null;
  baselineLocked: boolean;
  personalizedTargets: Record<string, number>;
  lastEvaluatedAt: string | null;
  phaseHistory: PhaseHistoryEntry[];
  latestWeightKg: number | null;
  latestVfaCm2: number | null;
}

