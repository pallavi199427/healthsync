/**
 * Patient Selection Service
 *
 * Purpose: Business logic for patient list management and filtering
 * Used by: PatientSelection.tsx component
 *
 * Responsibilities:
 * - Fetch patient list from API
 * - Categorize patients by priority and status
 * - Filter patients by search term, alerts, status
 * - Sort patients by various criteria
 * - Calculate patient list statistics
 */

import { Patient } from '../types';
import { fetchPatients } from './realApi'; // Changed from mockApi to realApi
import { logger } from '../utils/logger';

export interface PatientCategory {
  id: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  patients: Patient[];
  priority: number; // 1 = highest priority
}

export interface PatientListStats {
  total: number;
  urgent: number;
  needsReview: number;
  medicationReview: number;
  reversalProgram: number;
  stable: number;
  upcomingAppointments: number;
  overdueAppointments: number;
}

export interface PatientFilterOptions {
  searchTerm?: string;
  showOnlyCritical?: boolean;
  showOnlyWarning?: boolean;
  sortBy?: 'name' | 'lastSync' | 'alerts' | 'age' | 'priority';
  sortOrder?: 'asc' | 'desc';
}

/**
 * Fetch all patients for a given user
 */
export async function getPatientList(
  userId: string,
  authToken: string
): Promise<Patient[]> {
  try {
    const patients = await fetchPatients(userId, authToken);
    return patients;
  } catch (error) {
    logger.error('Failed to fetch patient list:', error);
    throw new Error('Unable to load patient list. Please try again.');
  }
}

/**
 * Categorize patients into priority-based groups
 */
export function categorizePatients(patients: Patient[]): PatientCategory[] {
  const categories: PatientCategory[] = [
    {
      id: 'urgent',
      title: '🚨 Urgent Attention',
      description: 'Critical alerts requiring immediate action',
      icon: '🚨',
      color: '#DC2626',
      patients: [],
      priority: 1
    },
    {
      id: 'appointments',
      title: '📅 Upcoming Appointments',
      description: 'Scheduled consultations today and this week',
      icon: '📅',
      color: '#2563EB',
      patients: [],
      priority: 2
    },
    {
      id: 'needs_review',
      title: '⚠️ Needs Review',
      description: 'Deteriorating trends or attention needed within 24-48h',
      icon: '⚠️',
      color: '#F59E0B',
      patients: [],
      priority: 3
    },
    {
      id: 'medication_review',
      title: '💊 Medication Review Pending',
      description: 'Dose adjustments or medication changes needed',
      icon: '💊',
      color: '#8B5CF6',
      patients: [],
      priority: 4
    },
    {
      id: 'reversal_program',
      title: '🎯 Reversal Protocol - New Patients',
      description: 'Recently enrolled in diabetes reversal program',
      icon: '🎯',
      color: '#0891B2',
      patients: [],
      priority: 5
    },
    {
      id: 'stable',
      title: '✅ Doing Well',
      description: 'Stable patients with good glucose control',
      icon: '✅',
      color: '#10B981',
      patients: [],
      priority: 6
    }
  ];

  // Categorize each patient
  patients.forEach(patient => {
    const category = determinePatientCategory(patient);
    const categoryObj = categories.find(c => c.id === category);
    if (categoryObj) {
      categoryObj.patients.push(patient);
    }
  });

  // Sort patients within each category by priority
  categories.forEach(category => {
    category.patients.sort((a, b) => a.status.priority - b.status.priority);
  });

  return categories;
}

/**
 * Determine which category a patient belongs to (primary category)
 */
function determinePatientCategory(patient: Patient): string {
  // Priority order: urgent > appointments > needs_review > medication > reversal > stable

  // 1. URGENT - Critical alerts or severe issues
  if (isUrgent(patient)) {
    return 'urgent';
  }

  // 2. UPCOMING APPOINTMENTS - Has appointment today or this week
  if (hasUpcomingAppointment(patient)) {
    return 'appointments';
  }

  // 3. NEEDS REVIEW - Deteriorating or requires attention
  if (needsReview(patient)) {
    return 'needs_review';
  }

  // 4. MEDICATION REVIEW - Pending medication changes
  if (needsMedicationReview(patient)) {
    return 'medication_review';
  }

  // 5. REVERSAL PROGRAM - Newly enrolled in reversal protocol
  if (inReversalProgram(patient)) {
    return 'reversal_program';
  }

  // 6. STABLE - Default category for stable patients
  return 'stable';
}

/**
 * Check if patient requires urgent attention
 */
function isUrgent(patient: Patient): boolean {
  // Critical glucose levels
  if (patient.latestGlucose && (patient.latestGlucose > 300 || patient.latestGlucose < 54)) {
    return true;
  }

  // Multiple critical alerts
  if (patient.alerts.critical > 2) {
    return true;
  }

  // No data sync for >48 hours
  if (patient.daysSinceLastSync > 2) {
    return true;
  }

  // Explicit urgent status
  if (patient.status.category === 'urgent') {
    return true;
  }

  return false;
}

/**
 * Check if patient has upcoming appointment
 */
function hasUpcomingAppointment(patient: Patient): boolean {
  const now = new Date();
  const oneWeekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  return patient.appointments.some(apt => {
    const aptDate = new Date(apt.date);
    return apt.status === 'scheduled' && aptDate >= now && aptDate <= oneWeekFromNow;
  });
}

/**
 * Check if patient needs review
 */
function needsReview(patient: Patient): boolean {
  // Poor time in range
  if (patient.timeInRange !== undefined && patient.timeInRange < 60) {
    return true;
  }

  // High variability
  if (patient.glucoseVariability !== undefined && patient.glucoseVariability > 36) {
    return true;
  }

  // Multiple warning alerts
  if (patient.alerts.warning > 5) {
    return true;
  }

  // Declining trend
  if (patient.status.trend === 'declining') {
    return true;
  }

  // Explicit needs review status
  if (patient.status.category === 'needs_review') {
    return true;
  }

  return false;
}

/**
 * Check if patient needs medication review
 */
function needsMedicationReview(patient: Patient): boolean {
  if (!patient.medicationReview) {
    return false;
  }

  return (
    patient.medicationReview.status === 'pending' ||
    patient.medicationReview.status === 'adjustment_needed'
  );
}

/**
 * Check if patient is in reversal program
 */
function inReversalProgram(patient: Patient): boolean {
  if (!patient.programEnrollment) {
    return false;
  }

  return (
    patient.programEnrollment.programName === 'reversal_protocol' &&
    patient.programEnrollment.status === 'active' &&
    (patient.programEnrollment.phaseWeek || 0) <= 12 // First 12 weeks
  );
}

/**
 * Calculate enhanced statistics for patient list
 */
export function calculatePatientStats(patients: Patient[]): PatientListStats {
  const now = new Date();
  const oneWeekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const upcomingAppointments = patients.filter(p =>
    p.appointments.some(apt => {
      const aptDate = new Date(apt.date);
      return apt.status === 'scheduled' && aptDate >= now && aptDate <= oneWeekFromNow;
    })
  ).length;

  const overdueAppointments = patients.filter(p =>
    p.appointments.some(apt => apt.status === 'overdue')
  ).length;

  return {
    total: patients.length,
    urgent: patients.filter(p => isUrgent(p)).length,
    needsReview: patients.filter(p => needsReview(p) && !isUrgent(p)).length,
    medicationReview: patients.filter(p => needsMedicationReview(p)).length,
    reversalProgram: patients.filter(p => inReversalProgram(p)).length,
    stable: patients.filter(p =>
      !isUrgent(p) &&
      !needsReview(p) &&
      !needsMedicationReview(p) &&
      !inReversalProgram(p)
    ).length,
    upcomingAppointments,
    overdueAppointments
  };
}

/**
 * Filter patients based on search and filter criteria
 */
export function filterPatients(
  patients: Patient[],
  options: PatientFilterOptions = {}
): Patient[] {
  let filtered = [...patients];

  // Search by name or ID
  if (options.searchTerm) {
    const term = options.searchTerm.toLowerCase();
    filtered = filtered.filter(
      p =>
        p.name.toLowerCase().includes(term) ||
        p.id.toLowerCase().includes(term)
    );
  }

  // Filter by alert type
  if (options.showOnlyCritical) {
    filtered = filtered.filter(p => p.alerts.critical > 0);
  }

  if (options.showOnlyWarning) {
    filtered = filtered.filter(p => p.alerts.warning > 0);
  }

  // Sort patients
  if (options.sortBy) {
    filtered = sortPatients(filtered, options.sortBy, options.sortOrder || 'asc');
  }

  return filtered;
}

/**
 * Sort patients by specified criteria
 */
export function sortPatients(
  patients: Patient[],
  sortBy: 'name' | 'lastSync' | 'alerts' | 'age' | 'priority',
  order: 'asc' | 'desc' = 'asc'
): Patient[] {
  const sorted = [...patients];
  const multiplier = order === 'asc' ? 1 : -1;

  sorted.sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return multiplier * a.name.localeCompare(b.name);

      case 'lastSync':
        return multiplier * (new Date(a.lastSync).getTime() - new Date(b.lastSync).getTime());

      case 'alerts':
        const aAlerts = a.alerts.critical * 10 + a.alerts.warning;
        const bAlerts = b.alerts.critical * 10 + b.alerts.warning;
        return multiplier * (bAlerts - aAlerts);

      case 'age':
        return multiplier * (a.age - b.age);

      case 'priority':
        return multiplier * (a.status.priority - b.status.priority);

      default:
        return 0;
    }
  });

  return sorted;
}

/**
 * Get patients with critical alerts (for quick access)
 */
export function getCriticalPatients(patients: Patient[]): Patient[] {
  return patients
    .filter(p => p.alerts.critical > 0)
    .sort((a, b) => b.alerts.critical - a.alerts.critical);
}

/**
 * Search patients by name or ID
 */
export function searchPatients(
  patients: Patient[],
  searchTerm: string
): Patient[] {
  if (!searchTerm || searchTerm.trim().length === 0) {
    return patients;
  }

  const term = searchTerm.toLowerCase().trim();

  return patients.filter(patient => {
    const nameMatch = patient.name.toLowerCase().includes(term);
    const idMatch = patient.id.toLowerCase().includes(term);

    return nameMatch || idMatch;
  });
}

/**
 * Get patients with appointments in date range
 */
export function getPatientsWithAppointments(
  patients: Patient[],
  startDate: Date,
  endDate: Date
): Patient[] {
  return patients.filter(p =>
    p.appointments.some(apt => {
      const aptDate = new Date(apt.date);
      return apt.status === 'scheduled' && aptDate >= startDate && aptDate <= endDate;
    })
  ).sort((a, b) => {
    const aNextApt = a.appointments
      .filter(apt => apt.status === 'scheduled')
      .map(apt => new Date(apt.date))
      .sort((d1, d2) => d1.getTime() - d2.getTime())[0];

    const bNextApt = b.appointments
      .filter(apt => apt.status === 'scheduled')
      .map(apt => new Date(apt.date))
      .sort((d1, d2) => d1.getTime() - d2.getTime())[0];

    if (!aNextApt) return 1;
    if (!bNextApt) return -1;
    return aNextApt.getTime() - bNextApt.getTime();
  });
}
