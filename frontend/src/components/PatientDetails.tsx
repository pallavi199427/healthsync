import { useState, useEffect, useRef } from 'react';
import { Patient, DashboardConfig, PatientData } from '../types';
// import { getPatientDetails, DATE_RANGES } from '../services/patientDetailsService';
import { fetchGlucoseData, fetchAGPData, fetchGlucoseMetrics, type AGPData, type GlucoseMetricsData } from '../services/healthMetricsApi';
import { formatTimestampIST } from '../services/formatService';
import { PATIENT_API_URL, API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import ComingSoon from './ComingSoon';
import CGMChart from './CGMChart';
import AGPChart from './AGPChart';
import GlucoseMetricsChart from './GlucoseMetricsChart';
import VideoCallRoom from './VideoCall/VideoCallRoom';
import ReportView from './ReportView';
import ProtocolView from './ProtocolView';
import FoodLog from './FoodLog';
import { VitalsSection } from './sections/VitalsSection';
import { ActivitySection } from './sections/ActivitySection';
import { SleepSection } from './sections/SleepSection';
import { LifestyleImpactEngine } from './sections/LifestyleImpactEngine';
import { ClinicalTargets } from './sections/ClinicalTargets';
import { PatientSupport } from './sections/PatientSupport';
import { ProactiveAlerts } from './shared/ProactiveAlerts';
import { CircadianHeatmap } from './shared/CircadianHeatmap';
import { EndocrinologistCrux } from './shared/EndocrinologistCrux';
import { useDateFilter } from '../hooks/useDateFilter';
import DailyMetricsSummary from './DailyMetricsSummary';
import DevicesView from './DevicesView';
import QuestionnaireView from './QuestionnaireView';
import BodyMetricsView from './BodyMetricsView';
import ProgressView from './ProgressView';
import PatientNotes from './PatientNotes';
import PhaseJourneyTracker from './PhaseJourneyTracker';
import PhaseCriteriaCard from './PhaseCriteriaCard';
import { PhaseResponse } from '../types';
import SettingsView from './SettingsView';
import { logger } from '../utils/logger';
import PatientJourney from './PatientJourney';
import ClinicalAuditView from './ClinicalAuditView';
import ClinicalSafetyPanel from './ClinicalSafetyPanel';
import './PatientDetails.css';

interface PatientDetailsProps {
  patient: Patient;
  config: DashboardConfig;
  onBack: () => void;
  onLogout: () => void;
  initialPage?: ActionPage;
}

type ActionPage = 'video' | 'protocol' | 'report' | 'progress' | 'foodlogs' | 'energy' | 'devices' | 'questionnaire' | 'bodymetrics' | 'notes' | 'targets' | 'audit' | 'phase' | 'clinical' | 'support' | null;
type OverviewTab = 'glucose' | 'vitals' | 'activity' | 'summary';


function PatientDetails({ patient, config, onBack, onLogout, initialPage = null }: PatientDetailsProps) {
  const [patientData, setPatientData] = useState<PatientData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<ActionPage>(initialPage);
  const [overviewTab, setOverviewTab] = useState<OverviewTab>('glucose');
  const [diabetesInfoExpanded, setDiabetesInfoExpanded] = useState(false);
  const [cgmWindowExpanded, setCgmWindowExpanded] = useState(false);
  const [notesCount, setNotesCount] = useState<number>(0);
  const [showSettings, setShowSettings] = useState(false);
  const [gearOpen, setGearOpen] = useState(false);
  const gearRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!gearOpen) return;
    const handler = (e: MouseEvent) => {
      if (gearRef.current && !gearRef.current.contains(e.target as Node)) {
        setGearOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [gearOpen]);

  // Daily glucose data (fetched separately for selected date only)
  const [dailyGlucoseReadings, setDailyGlucoseReadings] = useState<any[]>([]);
  const [loadingDaily, setLoadingDaily] = useState(false);

  // AGP data (fetched from backend API - pre-computed percentiles)
  const [agpData, setAgpData] = useState<AGPData | null>(null);
  const [loadingAgp, setLoadingAgp] = useState(false);

  // Glucose metrics data (TIR, dips, CV, NAUC, meal spikes - pre-computed from backend)
  const [glucoseMetrics, setGlucoseMetrics] = useState<GlucoseMetricsData | null>(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  // CGM session history for the sensor timeline banner
  const [cgmSessions, setCgmSessions] = useState<Array<{
    sessionStartedAt: string;
    expiresAt: string | null;
    deviceId: string | null;
    status: string;
  }>>([]);

  // Patient journey — from journey_milestones table
  const [journey, setJourney] = useState<Patient['journey'] | null>(patient.journey ?? null);

  // Date filter for health metrics
  const { selectedDate, setSelectedDate, setToday, goToPreviousDay, goToNextDay } = useDateFilter();

  useEffect(() => {
    loadPatientData();
    fetchNotesCount();
    fetchCgmSessions();
    fetchJourney();
  }, [patient.id]);

  const fetchJourney = async () => {
    try {
      const data = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/users/${patient.id}/journey`));
      setJourney({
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
      });
    } catch (_) {
      // journey not found — no-op
    }
  };

  const fetchNotesCount = async () => {
    try {
      const data = await apiFetch<{ count?: number; notes?: unknown[] }>(
        apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/notes/${patient.id}`)
      );
      setNotesCount(data.count ?? (Array.isArray(data.notes) ? data.notes.length : 0));
    } catch (error) {
      logger.error('Failed to fetch notes count:', error);
    }
  };

  const fetchCgmSessions = async () => {
    try {
      const url = apiUrl(API_CONFIG.BACKEND_API_URL, `/devices/history?include_inactive=true&user_id=${patient.id}`);
      const data = await apiFetch<{ devices?: any[] }>(url);
      const cgmDevices = (data.devices || []).filter((d: any) => d.tableSource === 'cgm');
      setCgmSessions(cgmDevices);
    } catch (error) {
      logger.error('Failed to fetch CGM sessions:', error);
    }
  };

  // Fetch AGP data (30 days ending at selectedDate) - pre-computed percentiles from backend
  useEffect(() => {
    if (!patient.id || !selectedDate) return;
    const controller = new AbortController();

    const fetchAGP = async () => {
      setLoadingAgp(true);
      try {
        const endDate = new Date(selectedDate);
        const startDate = new Date(selectedDate);
        startDate.setDate(startDate.getDate() - 30);

        const data = await fetchAGPData({
          userId: patient.id,
          startDate: startDate.toISOString().split('T')[0],
          endDate: endDate.toISOString().split('T')[0],
          intervalMinutes: 60,
        });

        if (!controller.signal.aborted) setAgpData(data);
      } catch (error) {
        if (!controller.signal.aborted) {
          logger.error('Failed to fetch AGP data:', error);
          setAgpData(null);
        }
      } finally {
        if (!controller.signal.aborted) setLoadingAgp(false);
      }
    };

    fetchAGP();
    return () => controller.abort();
  }, [patient.id, selectedDate]);

  // Fetch glucose metrics (30 days ending at selectedDate) - TIR, dips, CV, NAUC, meal spikes
  useEffect(() => {
    if (!patient.id || !selectedDate) return;
    const controller = new AbortController();

    const fetchMetrics = async () => {
      setLoadingMetrics(true);
      try {
        const endDate = new Date(selectedDate);
        const startDate = new Date(selectedDate);
        startDate.setDate(startDate.getDate() - 30);

        const data = await fetchGlucoseMetrics({
          userId: patient.id,
          startDate: startDate.toISOString().split('T')[0],
          endDate: endDate.toISOString().split('T')[0],
          timezone: 'Asia/Kolkata',
          includeDetails: true,
        });

        if (!controller.signal.aborted) setGlucoseMetrics(data);
      } catch (error) {
        if (!controller.signal.aborted) {
          logger.error('Failed to fetch glucose metrics:', error);
          setGlucoseMetrics(null);
        }
      } finally {
        if (!controller.signal.aborted) setLoadingMetrics(false);
      }
    };

    fetchMetrics();
    return () => controller.abort();
  }, [patient.id, selectedDate]);

  // Fetch glucose data for selected date only (max ~1,440 readings per day)
  useEffect(() => {
    const fetchDailyGlucose = async () => {
      if (!patient.id) return;

      setLoadingDaily(true);
      try {
        const glucoseData = await fetchGlucoseData({
          userId: patient.id,
          date: selectedDate,
          // timezone auto-detected by healthMetricsApi
        });

        // Transform health API format to chart format
        const transformedReadings = (glucoseData.readings || []).map((reading: any) => ({
          timestamp: reading.timestamp,
          value: reading.value,
          source: 'CGM' as const,
          calibrated: true
        }));

        setDailyGlucoseReadings(transformedReadings);
      } catch (error) {
        logger.error('Failed to fetch daily glucose:', error);
        setDailyGlucoseReadings([]);
      } finally {
        setLoadingDaily(false);
      }
    };

    fetchDailyGlucose();
  }, [patient.id, selectedDate]);

  const loadPatientData = async () => {
    try {
      setLoading(true);
      setError(null);

      // COMMENTED OUT: API fetch temporarily disabled until backend issues are resolved
      // const dateRange = DATE_RANGES.LAST_7_DAYS();
      // const data = await getPatientDetails(patient, config.authToken, { dateRange });
      // setPatientData(data);

      // TODO: Remove this mock data once API is working
      // Using empty mock data to allow page to load
      const mockData = {
        glucoseReadings: [],
        dateRange: {
          start: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          end: new Date().toISOString().split('T')[0]
        }
      };
      setPatientData(mockData as any);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patient data');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="ps-shell">
        <div className="ps-main">
        <div className="patient-details">
        <div className="loading">
          <div className="loading-spinner"></div>
          Loading patient data...
        </div>
        </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="ps-shell">
        <div className="ps-main">
          <div className="patient-details">
            <div className="error">{error}</div>
          </div>
        </div>
      </div>
    );
  }

  if (!patientData) {
    return null;
  }

  // All data processing done via backend API - no computation in UI
  // agpData is fetched from /v1/health/users/{user_id}/agp endpoint with pre-computed percentiles

  const patientNavItems = [
    {
      id: null as ActionPage,
      label: 'Overview',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>,
    },
    {
      id: 'audit' as ActionPage,
      label: 'Metabolic Audit',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>,
    },
    {
      id: 'clinical' as ActionPage,
      label: 'Clinical Safety',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>,
    },
    {
      id: 'video' as ActionPage,
      label: 'Video',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>,
    },
    {
      id: 'protocol' as ActionPage,
      label: 'Protocol',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
    },
    {
      id: 'report' as ActionPage,
      label: 'Report',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
    },
    {
      id: 'progress' as ActionPage,
      label: 'Progress',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>,
    },
    {
      id: 'foodlogs' as ActionPage,
      label: 'Food Logs',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>,
    },
    {
      id: 'devices' as ActionPage,
      label: 'Devices',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>,
    },
    {
      id: 'questionnaire' as ActionPage,
      label: 'Questionnaire',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
    },
    {
      id: 'bodymetrics' as ActionPage,
      label: 'Body Metrics',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>,
    },
    {
      id: 'notes' as ActionPage,
      label: 'Notes',
      badge: notesCount > 0 ? notesCount : undefined,
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
    },
    {
      id: 'phase' as ActionPage,
      label: 'Phase Journey',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
    },
  ];

  if (config.role === 'program_admin' || config.role === 'dha_admin') {
    patientNavItems.push({
      id: 'targets' as ActionPage,
      label: 'Clinical Targets',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>,
    });
  }

  if (config.role === 'program_admin') {
    patientNavItems.push({
      id: 'support' as ActionPage,
      label: 'Support',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><path d="M6 1v3M10 1v3M14 1v3"/></svg>,
    });
  }

  return (
    <div className="ps-shell">
      {/* ── Patient sidebar ── */}
      <aside className="ps-sidebar">
        <div className="ps-brand">
          <div className="ps-brand-logo">
            <svg width="28" height="28" viewBox="0 0 36 36" fill="none">
              <rect width="36" height="36" rx="8" fill="#0EA5E9"/>
              <path d="M6 18h5l3-7 4 14 3-10 2 3h7" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <span className="ps-brand-name">Revival365</span>
        </div>

        <nav className="ps-nav">
          {/* Back to patients */}
          <button type="button" className="ps-nav-item pd-back-nav" onClick={onBack}>
            <span className="ps-nav-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </span>
            <span className="ps-nav-label">All Patients</span>
          </button>

          <div className="pd-nav-divider"></div>

          {/* Patient section nav items */}
          {patientNavItems.map(item => (
            <button
              key={String(item.id)}
              type="button"
              className={`ps-nav-item${activePage === item.id ? ' ps-nav-active' : ''}`}
              onClick={() => setActivePage(item.id)}
            >
              <span className="ps-nav-icon">{item.icon}</span>
              <span className="ps-nav-label">{item.label}</span>
              {item.badge !== undefined && (
                <span className="ps-nav-badge">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="ps-sidebar-footer">
          <div className="ps-user-chip">
            <div className="ps-user-avatar">
              {config.userId.slice(0, 2).toUpperCase()}
            </div>
            <div className="ps-user-meta">
              <span className="ps-user-role">{config.role.replace('_', ' ')}</span>
              <span className="ps-user-id">{config.userId}</span>
            </div>
            <div className="ps-gear-wrap" ref={gearRef}>
              <button
                type="button"
                className="ps-gear-btn"
                onClick={() => setGearOpen(o => !o)}
                aria-label="Settings"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3"/>
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                </svg>
              </button>
              {gearOpen && (
                <div className="ps-gear-menu">
                  <button
                    type="button"
                    className="ps-gear-item"
                    onClick={() => { setShowSettings(true); setGearOpen(false); }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3"/>
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                    </svg>
                    Settings
                  </button>
                  <button
                    type="button"
                    className="ps-gear-item ps-gear-item-logout"
                    onClick={() => { setGearOpen(false); onLogout(); }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                      <polyline points="16 17 21 12 16 7"/>
                      <line x1="21" y1="12" x2="9" y2="12"/>
                    </svg>
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* ── Main area ── */}
      <div className="ps-main">
        {showSettings && <SettingsView config={config} />}
        {!showSettings && <div className="patient-details">
          {/* Top bar */}
          <div className="pd-topbar">
            <div className="pd-topbar-left">
              <div className="pd-patient-heading">
                <span className="pd-patient-name">{patient.name}</span>
                <div className="pd-patient-meta">
                  <span>ID: {patient.id}</span>
                  <span className="pd-dot">·</span>
                  <span>{patient.age} years old</span>
                  <span className="pd-dot">·</span>
                  <span>
                    {dailyGlucoseReadings.length > 0
                      ? formatTimestampIST(dailyGlucoseReadings[dailyGlucoseReadings.length - 1].timestamp)
                      : patient.lastSync
                      ? formatTimestampIST(patient.lastSync)
                      : 'No sync data'}
                  </span>
                  <span className="pd-dot">·</span>
                  <button
                    className="diabetes-info-toggle"
                    onClick={() => setDiabetesInfoExpanded(!diabetesInfoExpanded)}
                  >
                    {diabetesInfoExpanded ? 'Hide Info' : 'Diabetes Info'}
                  </button>
                </div>
              </div>
            </div>
            <div className="pd-topbar-right">
              <ProactiveAlerts userId={patient.id} currentUserName={config.userName} />
              <div className="date-filter-controls">
                <span className="date-filter-label">Date:</span>
                <button className="date-nav-btn" onClick={goToPreviousDay} disabled={loadingDaily} aria-label="Previous day">‹</button>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="date-input"
                  disabled={loadingDaily}
                />
                <button className="date-nav-btn" onClick={goToNextDay} disabled={loadingDaily} aria-label="Next day">›</button>
                <button className="date-quick-btn" onClick={setToday} disabled={loadingDaily}>Today</button>
              </div>
            </div>
          </div>

          {/* Patient Journey Stage Tracker and CGM Window - Overview page only */}
          {activePage === null && (
            <>
              {/* Patient Journey Stage Tracker */}
              {journey && journey.milestones.length > 0 && <PatientJourney journey={journey} />}

              {/* CGM Sensor Timeline - Collapsible */}
              {cgmSessions.length > 0 && (
                <div className="pd-cgm-timeline">
                  <button
                    className="cgm-timeline-header-btn"
                    onClick={() => setCgmWindowExpanded(!cgmWindowExpanded)}
                  >
                    <div className="cgm-timeline-header">
                      <span className="cgm-timeline-title">CGM WEAR WINDOW</span>
                      <span className="cgm-timeline-count">{cgmSessions.length} session{cgmSessions.length !== 1 ? 's' : ''}</span>
                    </div>
                    <svg
                      className={`cgm-timeline-chevron ${cgmWindowExpanded ? 'expanded' : ''}`}
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <polyline points="4 6 8 10 12 6" />
                    </svg>
                  </button>
                  {cgmWindowExpanded && (
                    <div className="cgm-timeline-list">
                      {cgmSessions.map((session, idx) => {
                        const startDate = new Date(session.sessionStartedAt);
                        const endDate = session.expiresAt ? new Date(session.expiresAt) : new Date(startDate.getTime() + 15 * 24 * 60 * 60 * 1000);
                        const now = new Date();
                        const elapsed = now.getTime() - startDate.getTime();
                        const total = endDate.getTime() - startDate.getTime();
                        const progressPct = Math.min(100, Math.max(0, (elapsed / total) * 100));
                        const diffDays = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                        const isExpired = diffDays < 0;
                        const isActive = !isExpired && session.status.toLowerCase() === 'active';
                        const severity = isExpired ? 'expired' : diffDays <= 1 ? 'critical' : diffDays <= 3 ? 'warning' : 'ok';

                        return (
                          <button
                            key={idx}
                            className={`cgm-session-row cgm-${severity}`}
                            onClick={() => {
                              setActivePage(null);
                              setSelectedDate(startDate.toISOString().split('T')[0]);
                            }}
                            title={`Click to view glucose data for this sensor window`}
                          >
                            <div className="cgm-session-dot" />
                            <div className="cgm-session-info">
                              <div className="cgm-session-label">Sensor {idx + 1}</div>
                              <div className="cgm-session-dates">
                                Applied: {startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} → Expires: {endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                              </div>
                            </div>
                            <div className="cgm-session-bar-wrap">
                              <div className="cgm-session-bar-fill" style={{ width: `${progressPct}%` }} />
                            </div>
                            <div className="cgm-session-status">
                              <span className={`cgm-status-badge cgm-badge-${severity}`}>
                                {isExpired ? '✕ Expired' : isActive ? (diffDays > 3 ? `✓ ${diffDays}d left` : `⚠ ${diffDays}d left`) : '—'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Diabetes info panel */}
          {diabetesInfoExpanded && (
            <div className="diabetes-info-panel">
              {patient.isDiabetic === 1 ? (
                <div className="diabetes-info-grid">
                  {patient.diabeticDuration && (
                    <div className="diabetes-info-item">
                      <span className="info-label">Duration:</span>
                      <span className="info-value">{patient.diabeticDuration}</span>
                    </div>
                  )}
                  <div className="diabetes-info-item">
                    <span className="info-label">On Insulin:</span>
                    <span className="info-value">{patient.isOnInsulin === 1 ? 'Yes' : 'No'}</span>
                  </div>
                  <div className="diabetes-info-item">
                    <span className="info-label">On Medication:</span>
                    <span className="info-value">{patient.isOnMedication === 1 ? 'Yes' : 'No'}</span>
                  </div>
                </div>
              ) : (
                <div className="diabetes-info-non-diabetic">
                  <span className="non-diabetic-label">Status:</span>
                  <span className="non-diabetic-value">Non-Diabetic</span>
                </div>
              )}
            </div>
          )}

          {/* Active section content */}
          {activePage === 'video' && <VideoCallRoom patient={patient} config={config} onBack={() => setActivePage(null)} />}
          {activePage === 'protocol' && (
            <ProtocolView
              patient={patient}
              config={config}
              onBack={() => setActivePage(null)}
            />
          )}
          {activePage === 'report' && (
            <ReportView userId={patient.id} />
          )}
          {activePage === 'audit' && (
            <ClinicalAuditView userId={patient.id} onBack={() => setActivePage(null)} />
          )}
          {activePage === 'clinical' && (
            <ClinicalSafetyPanel userId={patient.id} currentUserName={config.userName} />
          )}
          {activePage === 'progress' && (
            <ProgressView
              patient={patient}
              config={config}
              onBack={() => setActivePage(null)}
            />
          )}
          {activePage === 'foodlogs' && <FoodLog patient={patient} config={config} onBack={() => setActivePage(null)} />}
          {activePage === 'energy' && <ComingSoon title="Energy Dynamics" onBack={() => setActivePage(null)} />}
          {activePage === 'devices' && <DevicesView userId={patient.id} onBack={() => setActivePage(null)} />}
          {activePage === 'questionnaire' && (
            <QuestionnaireView
              userId={patient.id}
              onBack={() => setActivePage(null)}
              currentUserName={config.userName}
              currentUserRole={config.role}
              patientName={patient.name}
            />
          )}
          {activePage === 'bodymetrics' && (
            <BodyMetricsView userId={patient.id} currentUserName="Admin" patientAge={patient.age} onBack={() => setActivePage(null)} />
          )}
          {activePage === 'notes' && (
            <PatientNotes userId={patient.id} currentUserName={config.userName} onBack={() => setActivePage(null)} />
          )}
          {activePage === 'targets' && (
            <ClinicalTargets patient={patient} config={config} />
          )}
          {activePage === 'support' && config.role === 'program_admin' && (
            <PatientSupport patient={patient} config={config} />
          )}
          {activePage === 'phase' && (
            <PhaseProgressView
              userId={patient.id}
              onBack={() => setActivePage(null)}
            />
          )}

          {/* Overview (default) */}
          {activePage === null && (
          <>
          {/* Overview topic tabs */}
          <div className="ov-tabs">
            <button
              type="button"
              className={`ov-tab${overviewTab === 'glucose' ? ' ov-tab-active' : ''}`}
              onClick={() => setOverviewTab('glucose')}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
              Glucose
            </button>
            <button
              type="button"
              className={`ov-tab${overviewTab === 'vitals' ? ' ov-tab-active' : ''}`}
              onClick={() => setOverviewTab('vitals')}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
              Vitals
            </button>
            <button
              type="button"
              className={`ov-tab${overviewTab === 'activity' ? ' ov-tab-active' : ''}`}
              onClick={() => setOverviewTab('activity')}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
              Activity &amp; Sleep
            </button>
            <button
              type="button"
              className={`ov-tab${overviewTab === 'summary' ? ' ov-tab-active' : ''}`}
              onClick={() => setOverviewTab('summary')}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
              Summary
            </button>
          </div>

          <div className="pd-scroll-body">

          {/* ── Tab: Glucose ── */}
          {overviewTab === 'glucose' && (
            <div className="ov-tab-content">
              {/* Row 1: Daily CGM + AGP side by side */}
              <div className="graphs-grid">
                {loadingDaily ? (
                  <div className="graph-card">
                    <div className="graph-content">
                      <div className="loading-skeleton">
                        <div className="skeleton-pulse" style={{ height: '300px' }}>
                          <div className="skeleton-text">Loading...</div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <CGMChart readings={dailyGlucoseReadings} height={300} targetThresholds={patient.targetThresholds} />
                )}

                <div className="graph-card">
                  <div className="graph-card-header">
                    <h3>AGP (Last 30 Days)</h3>
                    <span className="graph-subtitle">Ambulatory Glucose Profile</span>
                  </div>
                  <div className="graph-content">
                    {loadingAgp ? (
                      <div className="loading-skeleton">
                        <div className="skeleton-pulse" style={{ height: '280px' }}>
                          <div className="skeleton-text">Loading...</div>
                        </div>
                      </div>
                    ) : agpData ? (
                      <AGPChart data={agpData} height={280} />
                    ) : (
                      <div className="ov-empty">No AGP data available</div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: TIR · Avg Glucose · CV% · NAUC */}
              <div className="graphs-grid graphs-grid-4">
                <div className="graph-card">
                  <div className="graph-card-header">
                    <h3>Time in Range</h3>
                    <span className="graph-subtitle">TBR / TIR / TAR</span>
                  </div>
                  <div className="graph-content graph-content-sm">
                    {loadingMetrics ? (
                      <div className="ov-loading">Loading...</div>
                    ) : glucoseMetrics && glucoseMetrics.timeInRange.overall.tir !== undefined ? (
                      <div style={{ width: '100%' }}>
                        <div className="ov-metric-summary">
                          TIR {glucoseMetrics.timeInRange.overall.tir.toFixed(1)}%
                          &nbsp;·&nbsp;TBR {glucoseMetrics.timeInRange.overall.tbr.toFixed(1)}%
                          &nbsp;·&nbsp;TAR {glucoseMetrics.timeInRange.overall.tar.toFixed(1)}%
                        </div>
                        <GlucoseMetricsChart data={glucoseMetrics} metricType="timeInRange" height={200} color="#10B981" />
                      </div>
                    ) : (
                      <div className="ov-empty">No data</div>
                    )}
                  </div>
                </div>

                <div className="graph-card">
                  <div className="graph-card-header">
                    <h3>Avg Glucose</h3>
                    <span className="graph-subtitle">Daily mean mg/dL</span>
                  </div>
                  <div className="graph-content graph-content-sm">
                    {loadingMetrics ? (
                      <div className="ov-loading">Loading...</div>
                    ) : glucoseMetrics && glucoseMetrics.averageGlucose.overall.mean !== undefined ? (
                      <div style={{ width: '100%' }}>
                        <div className="ov-metric-summary">
                          Mean {glucoseMetrics.averageGlucose.overall.mean.toFixed(1)} mg/dL
                          &nbsp;·&nbsp;SD {glucoseMetrics.averageGlucose.overall.stdDev.toFixed(1)}
                        </div>
                        <GlucoseMetricsChart data={glucoseMetrics} metricType="averageGlucose" height={200} color="#3B82F6" />
                      </div>
                    ) : (
                      <div className="ov-empty">No data</div>
                    )}
                  </div>
                </div>

                <div className="graph-card">
                  <div className="graph-card-header">
                    <h3>CV%</h3>
                    <span className="graph-subtitle">Glucose variability</span>
                  </div>
                  <div className="graph-content graph-content-sm">
                    {loadingMetrics ? (
                      <div className="ov-loading">Loading...</div>
                    ) : glucoseMetrics && glucoseMetrics.averageGlucose.overall.cv !== undefined ? (
                      <div style={{ width: '100%' }}>
                        <div className="ov-metric-summary">
                          CV {glucoseMetrics.averageGlucose.overall.cv.toFixed(1)}%
                        </div>
                        <GlucoseMetricsChart data={glucoseMetrics} metricType="cv" height={200} color="#EC4899" />
                      </div>
                    ) : (
                      <div className="ov-empty">No data</div>
                    )}
                  </div>
                </div>

                <div className="graph-card">
                  <div className="graph-card-header">
                    <h3>NAUC</h3>
                    <span className="graph-subtitle">Nocturnal AUC (22–06h)</span>
                  </div>
                  <div className="graph-content graph-content-sm">
                    {loadingMetrics ? (
                      <div className="ov-loading">Loading...</div>
                    ) : glucoseMetrics && glucoseMetrics.nauc.overall !== undefined && glucoseMetrics.nauc.overall !== 0 ? (
                      <div style={{ width: '100%' }}>
                        <div className="ov-metric-summary">
                          {glucoseMetrics.nauc.overall.toFixed(1)} mg·h/dL
                        </div>
                        <GlucoseMetricsChart data={glucoseMetrics} metricType="nauc" height={200} color="#8B5CF6" />
                      </div>
                    ) : (
                      <div className="ov-empty">No data</div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 3: Stat strip — eHbA1c · Dips · Meal Spikes */}
              <div className="ov-stat-strip">
                {glucoseMetrics && glucoseMetrics.glucoseDips.overall.totalDips !== undefined && (
                  <div className="ov-stat-pill">
                    <span className="ov-stat-label">Glucose Dips</span>
                    <span className="ov-stat-value">{glucoseMetrics.glucoseDips.overall.totalDips} total</span>
                    <span className="ov-stat-sub">{glucoseMetrics.glucoseDips.overall.dayDips} day · {glucoseMetrics.glucoseDips.overall.nightDips} night</span>
                  </div>
                )}
                {glucoseMetrics && glucoseMetrics.mealSpikes.overall.totalSpikes !== undefined && (
                  <div className="ov-stat-pill">
                    <span className="ov-stat-label">Meal Spikes</span>
                    <span className="ov-stat-value">{glucoseMetrics.mealSpikes.overall.totalSpikes} detected</span>
                    {glucoseMetrics.mealSpikes.overall.avgSpike !== undefined && (
                      <span className="ov-stat-sub">Avg {glucoseMetrics.mealSpikes.overall.avgSpike.toFixed(1)} mg/dL</span>
                    )}
                  </div>
                )}
                {glucoseMetrics && glucoseMetrics.averageGlucose.overall.mean !== undefined && (
                  <div className="ov-stat-pill">
                    <span className="ov-stat-label">eHbA1c (est.)</span>
                    <span className="ov-stat-value">{((glucoseMetrics.averageGlucose.overall.mean + 46.7) / 28.7).toFixed(1)}%</span>
                    <span className="ov-stat-sub">from mean glucose</span>
                  </div>
                )}
              </div>
              <CircadianHeatmap userId={patient.id} selectedDate={selectedDate} />
            </div>
          )}

          {/* ── Tab: Vitals ── */}
          {overviewTab === 'vitals' && (
            <div className="ov-tab-content">
              <VitalsSection userId={patient.id} selectedDate={selectedDate} />
            </div>
          )}

          {/* ── Tab: Activity & Sleep ── */}
          {overviewTab === 'activity' && (
            <div className="ov-tab-content">
              <LifestyleImpactEngine userId={patient.id} selectedDate={selectedDate} />
              <ActivitySection userId={patient.id} selectedDate={selectedDate} />
              <SleepSection userId={patient.id} selectedDate={selectedDate} />
            </div>
          )}

          {/* ── Tab: Summary ── */}
          {overviewTab === 'summary' && (
            <div className="ov-tab-content">
              <DailyMetricsSummary userId={patient.id} selectedDate={selectedDate} />
              <EndocrinologistCrux
                metrics={glucoseMetrics}
                isOnInsulin={patient.isOnInsulin === 1}
                isOnMedication={patient.isOnMedication === 1}
                targetThresholds={patient.targetThresholds}
                agpData={agpData ?? undefined}
              />
              {glucoseMetrics && (
                <div className="ov-summary-grid">
                  {glucoseMetrics.timeInRange.overall.tir !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">TIR</span>
                      <span className="ov-sc-value">{glucoseMetrics.timeInRange.overall.tir.toFixed(1)}%</span>
                    </div>
                  )}
                  {glucoseMetrics.timeInRange.overall.tbr !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">TBR</span>
                      <span className="ov-sc-value">{glucoseMetrics.timeInRange.overall.tbr.toFixed(1)}%</span>
                    </div>
                  )}
                  {glucoseMetrics.timeInRange.overall.tar !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">TAR</span>
                      <span className="ov-sc-value">{glucoseMetrics.timeInRange.overall.tar.toFixed(1)}%</span>
                    </div>
                  )}
                  {glucoseMetrics.averageGlucose.overall.mean !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">Mean Glucose</span>
                      <span className="ov-sc-value">{glucoseMetrics.averageGlucose.overall.mean.toFixed(1)} <span className="ov-sc-unit">mg/dL</span></span>
                    </div>
                  )}
                  {glucoseMetrics.averageGlucose.overall.cv !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">CV%</span>
                      <span className="ov-sc-value">{glucoseMetrics.averageGlucose.overall.cv.toFixed(1)}%</span>
                    </div>
                  )}
                  {glucoseMetrics.glucoseDips.overall.totalDips !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">Dips</span>
                      <span className="ov-sc-value">{glucoseMetrics.glucoseDips.overall.totalDips}</span>
                    </div>
                  )}
                  {glucoseMetrics.mealSpikes.overall.totalSpikes !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">Meal Spikes</span>
                      <span className="ov-sc-value">{glucoseMetrics.mealSpikes.overall.totalSpikes}</span>
                    </div>
                  )}
                  {glucoseMetrics.averageGlucose.overall.mean !== undefined && (
                    <div className="ov-summary-cell">
                      <span className="ov-sc-label">eHbA1c</span>
                      <span className="ov-sc-value">{((glucoseMetrics.averageGlucose.overall.mean + 46.7) / 28.7).toFixed(1)}%</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          </div>
          </>
          )}
        </div>}
      </div>
    </div>
  );
}

function PhaseProgressView({ userId, onBack }: { userId: string; onBack: () => void }) {
  const [data, setData] = useState<PhaseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const d = await apiFetch<PhaseResponse>(apiUrl(API_CONFIG.BACKEND_API_URL, `/phases/${userId}`));
        setData(d);
      } catch (err: any) {
        setError(err?.message || 'Failed to load phase data');
      } finally {
        setLoading(false);
      }
    })();
  }, [userId]);

  const handleOverride = async (newStatus: string, notes: string) => {
    await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/phases/${userId}/override-status`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_status: newStatus, notes, updated_by: 'doctor' }),
    });
    const updated = await apiFetch<PhaseResponse>(apiUrl(API_CONFIG.BACKEND_API_URL, `/phases/${userId}`));
    setData(updated);
  };

  const handleConfirmAdvance = async () => {
    await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/phases/${userId}/confirm-advance?updated_by=doctor`), {
      method: 'POST',
    });
    const updated = await apiFetch<PhaseResponse>(apiUrl(API_CONFIG.BACKEND_API_URL, `/phases/${userId}`));
    setData(updated);
  };

  return (
    <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '4px' }}>
        <button
          onClick={onBack}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--r365-fg-3)', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '13px' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="15 18 9 12 15 6" />
          </svg>
          Back
        </button>
        <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--r365-fg-1)' }}>Phase Journey</h2>
      </div>

      {loading && (
        <div style={{ color: 'var(--r365-fg-4)', fontSize: '13px', padding: '32px 0', textAlign: 'center' }}>
          Loading phase data…
        </div>
      )}

      {error && !loading && (
        <div style={{ background: 'var(--r365-critical-soft)', color: 'var(--r365-critical-deep)', padding: '12px 16px', borderRadius: '8px', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {data && !loading && (
        <>
          <PhaseJourneyTracker data={data} />
          <PhaseCriteriaCard
            data={data}
            onOverride={handleOverride}
            onConfirmAdvance={handleConfirmAdvance}
          />
        </>
      )}
    </div>
  );
}

export default PatientDetails;
