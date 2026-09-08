import { useState, useMemo, useRef, useEffect } from 'react';
import { Patient, DashboardConfig } from '../types';
import PatientDetails from './PatientDetails';
import DashboardStats from './DashboardStats';
import SettingsView from './SettingsView';
import SettingsManagement from './SettingsManagement';
import TeamManagement from './TeamManagement';
import SupportQueueHome from './SupportQueueHome';
import SystemStatusDashboard from './SystemStatusDashboard';
import { categorizePatients, calculatePatientStats, searchPatients, PatientCategory } from '../services/patientSelectionService';
import { listStaff, listPendingStaff, StaffItem } from '../services/staffAdminService';
import { assignDoctor, assignDha } from '../services/patientSupportService';
import './PatientSelection.css';

interface PatientSelectionProps {
  patients: Patient[];
  config: DashboardConfig;
  onLogout: () => void;
}

function formatRecency(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function tirSubLabel(tir: number | null | undefined): string {
  if (tir == null) return '';
  if (tir >= 70) return 'At target';
  if (tir >= 50) return 'Below target';
  return 'Well below target';
}

function getInitials(name: string): string {
  return name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
}

const AVATAR_COLORS = [
  '#0EA5E9', '#8B5CF6', '#10B981', '#F59E0B', '#EF4444', '#3B82F6',
];

function avatarColor(name: string): string {
  return AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
}

const CLINICAL_STATUS_LABELS: Record<string, string> = {
  urgent: 'Critical hypo',
  appointments: 'Appointment',
  needs_review: 'Needs review',
  medication_review: 'Med review',
  reversal_program: 'Reversal',
  stable: 'Stable',
};

function getTodayLabel(): string {
  return new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}


interface WorklistTableProps {
  patients: Patient[];
  onPatientClick: (p: Patient) => void;
  isAdmin?: boolean;
  doctors?: StaffItem[];
  dhaStaff?: StaffItem[];
  onAssignDoctor?: (patient: Patient, doctorId: number | null) => void;
  onAssignDha?: (patient: Patient, dhaId: number | null) => void;
}

function WorklistTable({ patients, onPatientClick, isAdmin, doctors, dhaStaff, onAssignDoctor, onAssignDha }: WorklistTableProps) {
  return (
    <table className="ps-worklist">
      <thead>
        <tr>
          <th>Patient</th>
          <th>Last Reading</th>
          <th>{isAdmin ? 'Doctor / DHA' : 'Time in Range'}</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {patients.map(patient => {
          const glucose = patient.latestGlucose;
          const glucoseClass = glucose == null ? '' : glucose > 180 ? 'ps-gl-high' : glucose < 70 ? 'ps-gl-low' : 'ps-gl-ok';
          const tir = patient.timeInRange;
          const isUrgent = patient.status.category === 'urgent';

          return (
            <tr key={patient.id} className={isUrgent ? 'ps-row-urgent' : ''} onClick={() => onPatientClick(patient)}>
              {/* Patient */}
              <td>
                <div className="ps-tbl-patient">
                  <div className="ps-tbl-avatar" style={{ background: avatarColor(patient.name) }}>
                    {getInitials(patient.name)}
                  </div>
                  <div>
                    <div className="ps-tbl-name">{patient.name}</div>
                    <div className="ps-tbl-meta">#{patient.id} · {(patient as any).age ? `${(patient as any).age}y` : ''} · {(patient as any).condition || (patient as any).type || ''}</div>
                  </div>
                </div>
              </td>

              {/* Last Reading */}
              <td>
                <div className={`ps-tbl-glucose ${glucoseClass}`}>
                  {glucose != null ? `${glucose} mg/dL` : '—'}
                </div>
                <div className="ps-tbl-recency">
                  {patient.lastSync ? formatRecency(patient.lastSync) : 'Never'}
                </div>
              </td>

              {/* TIR (doctor/DHA view) or Doctor/DHA assignment (admin view) */}
              <td onClick={e => isAdmin && e.stopPropagation()}>
                {isAdmin ? (
                  <div className="ps-assign-cell" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <select
                      className="ps-assign-select"
                      value={patient.assignedDoctorId ?? ''}
                      onChange={e => onAssignDoctor?.(patient, e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">Unassigned doctor</option>
                      {(doctors ?? []).map(d => (
                        <option key={d.id} value={d.id}>{d.full_name || d.email}</option>
                      ))}
                    </select>
                    <select
                      className="ps-assign-select"
                      value={patient.assignedDhaId ?? ''}
                      onChange={e => onAssignDha?.(patient, e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">Unassigned DHA</option>
                      {(dhaStaff ?? []).map(d => (
                        <option key={d.id} value={d.id}>{d.full_name || d.email}</option>
                      ))}
                    </select>
                  </div>
                ) : tir != null ? (
                  <div>
                    <div className="ps-tbl-tir-val">{tir}%</div>
                    <div className="ps-tbl-tir-sub" style={{ color: tir >= 70 ? '#10B981' : tir >= 50 ? '#F59E0B' : '#EF4444' }}>
                      {tirSubLabel(tir)}
                    </div>
                  </div>
                ) : <span className="ps-al-none">—</span>}
              </td>

              {/* Status */}
              <td>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                  <span className={`ps-status-pill ps-status-${patient.status.category}`}>
                    <span className="ps-status-dot" />
                    {CLINICAL_STATUS_LABELS[patient.status.category] ?? patient.status.category}
                  </span>
                  {patient.journey?.currentMilestoneKey && (() => {
                    const PHASE_COLOR: Record<string, string> = {
                      onboarding: '#3B82F6', labprep: '#F59E0B',
                      lab: '#EF4444', monitoring: '#10B981',
                    };
                    const currentMs = patient.journey!.milestones.find(
                      m => m.milestoneKey === patient.journey!.currentMilestoneKey
                    );
                    if (!currentMs) return null;
                    const color = PHASE_COLOR[currentMs.phase] ?? '#6B7280';
                    return (
                      <span style={{
                        fontSize: 10, fontWeight: 600, color, letterSpacing: '0.3px',
                        background: `${color}14`, border: `1px solid ${color}30`,
                        borderRadius: 20, padding: '1px 7px', whiteSpace: 'nowrap',
                      }}>
                        {currentMs.title}
                      </span>
                    );
                  })()}
                </div>
              </td>

              {/* Open */}
              <td><span className="ps-view-btn">Open →</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PatientSelection({ patients, config, onLogout }: PatientSelectionProps) {
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [initialPatientPage, setInitialPatientPage] = useState<'support' | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(['urgent', 'appointments', 'needs_review', 'medication_review', 'reversal_program', 'stable'])
  );
  const [activeNav, setActiveNav] = useState('home');
  // activeCategoryFilter: used when a stat card is clicked to jump to a specific category
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string | null>(null);
  const [gearOpen, setGearOpen] = useState(false);
  const gearRef = useRef<HTMLDivElement>(null);

  const isAdmin = config.role === 'program_admin';
  const [staffList, setStaffList] = useState<StaffItem[]>([]);
  const [pendingStaffCount, setPendingStaffCount] = useState(0);
  const [doctorFilterId, setDoctorFilterId] = useState<number | null>(null);
  const [dhaFilterId, setDhaFilterId] = useState<number | null>(null);
  const [patientDoctorOverrides, setPatientDoctorOverrides] = useState<Record<string, number | null>>({});
  const [patientDhaOverrides, setPatientDhaOverrides] = useState<Record<string, number | null>>({});

  useEffect(() => {
    if (!isAdmin) return;
    listStaff().then(setStaffList).catch(() => setStaffList([]));
    listPendingStaff().then(list => setPendingStaffCount(list.length)).catch(() => setPendingStaffCount(0));
  }, [isAdmin]);

  const doctors = useMemo(() => staffList.filter(s => s.role === 'doctor'), [staffList]);
  const dhaStaff = useMemo(() => staffList.filter(s => s.role === 'dha_admin'), [staffList]);

  const patientsWithAssignments = useMemo(() => {
    if (!isAdmin) return patients;
    return patients.map(p => ({
      ...p,
      assignedDoctorId: p.id in patientDoctorOverrides ? patientDoctorOverrides[p.id] : p.assignedDoctorId,
      assignedDhaId: p.id in patientDhaOverrides ? patientDhaOverrides[p.id] : p.assignedDhaId,
    }));
  }, [patients, isAdmin, patientDoctorOverrides, patientDhaOverrides]);

  const handleAssignDoctor = (patient: Patient, doctorId: number | null) => {
    setPatientDoctorOverrides(prev => ({ ...prev, [patient.id]: doctorId }));
    void assignDoctor(patient.id, doctorId).catch(() => {
      setPatientDoctorOverrides(prev => ({ ...prev, [patient.id]: patient.assignedDoctorId ?? null }));
    });
  };

  const handleAssignDha = (patient: Patient, dhaId: number | null) => {
    setPatientDhaOverrides(prev => ({ ...prev, [patient.id]: dhaId }));
    void assignDha(patient.id, dhaId).catch(() => {
      setPatientDhaOverrides(prev => ({ ...prev, [patient.id]: patient.assignedDhaId ?? null }));
    });
  };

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

  const stats = useMemo(() => calculatePatientStats(patients), [patients]);

  const doctorFilteredPatients = useMemo(() => {
    let result = patientsWithAssignments;
    if (doctorFilterId != null) result = result.filter(p => p.assignedDoctorId === doctorFilterId);
    if (dhaFilterId != null) result = result.filter(p => p.assignedDhaId === dhaFilterId);
    return result;
  }, [patientsWithAssignments, doctorFilterId, dhaFilterId]);

  const filteredPatients = useMemo(() =>
    searchTerm ? searchPatients(doctorFilteredPatients, searchTerm) : doctorFilteredPatients,
    [doctorFilteredPatients, searchTerm]
  );

  const categories = useMemo(() =>
    categorizePatients(filteredPatients),
    [filteredPatients]
  );

  // Non-stable categories for Home view
  const actionableCategories = useMemo(() =>
    categories.filter(c => c.id !== 'stable' && c.patients.length > 0),
    [categories]
  );

  const actionableBadge = stats.urgent + stats.needsReview + stats.medicationReview + stats.reversalProgram + stats.upcomingAppointments;

  // Alert patients: anyone with critical or warning alerts
  const alertPatients = useMemo(() =>
    patients
      .filter(p => p.alerts.critical > 0 || p.alerts.warning > 0)
      .sort((a, b) => (b.alerts.critical * 10 + b.alerts.warning) - (a.alerts.critical * 10 + a.alerts.warning)),
    [patients]
  );

  const handlePatientClick = (patient: Patient) => setSelectedPatient(patient);
  const handleBack = () => { setSelectedPatient(null); setInitialPatientPage(null); };
  const handleSupportQueueSelect = (patient: Patient, initialPage: 'support') => {
    setSelectedPatient(patient);
    setInitialPatientPage(initialPage);
  };

  // Stat card click: navigate to patients view filtered to that category
  const handleStatCardClick = (navTarget: string) => {
    if (navTarget === 'patients') {
      setActiveCategoryFilter(null);
    } else if (navTarget.startsWith('patients-')) {
      setActiveCategoryFilter(navTarget.replace('patients-', ''));
    }
    setActiveNav('patients');
  };

  const toggleCategory = (categoryId: string) => {
    const newExpanded = new Set(expandedCategories);
    if (newExpanded.has(categoryId)) {
      newExpanded.delete(categoryId);
    } else {
      newExpanded.add(categoryId);
    }
    setExpandedCategories(newExpanded);
  };

  if (selectedPatient) {
    return (
      <PatientDetails
        patient={selectedPatient}
        config={config}
        onBack={handleBack}
        onLogout={onLogout}
        initialPage={initialPatientPage}
      />
    );
  }

  const navItems = [
    ...(config.role !== 'technical_admin' ? [{
      id: 'home', label: 'Home',
      badge: actionableBadge > 0 ? actionableBadge : undefined,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
          <polyline points="9 22 9 12 15 12 15 22"/>
        </svg>
      ),
    },
    {
      id: 'patients', label: 'Patients',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
      ),
    },
    {
      id: 'alerts', label: 'Alerts',
      badge: stats.urgent > 0 ? stats.urgent : undefined,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
        </svg>
      ),
    },
    {
      id: 'analytics', label: 'Analytics',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
        </svg>
      ),
    }] : []),
    ...(config.role === 'program_admin' ? [{
      id: 'team', label: 'Team',
      badge: pendingStaffCount > 0 ? pendingStaffCount : undefined,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          <line x1="19" y1="8" x2="19" y2="14"/><line x1="16" y1="11" x2="22" y2="11"/>
        </svg>
      ),
    }] : []),
    ...(config.role === 'technical_admin' ? [{
      id: 'home', label: 'Status',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 3v18h18" />
          <path d="m19 9-5 5-4-4-3 3" />
        </svg>
      ),
    }, {
      id: 'app-settings', label: 'Settings',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      ),
    }] : []),
  ];

  function renderCategorySection(category: PatientCategory) {
    if (category.patients.length === 0) return null;
    const isExpanded = expandedCategories.has(category.id);
    return (
      <div key={category.id} className={`ps-cat ps-cat-${category.id}`}>
        <button
          type="button"
          className="ps-cat-header"
          onClick={() => toggleCategory(category.id)}
        >
          <div className="ps-cat-left">
            <span className={`ps-cat-dot ps-dot-${category.id}`}></span>
            <span className="ps-cat-title">{category.title}</span>
            <span className="ps-cat-count">{category.patients.length}</span>
          </div>
          <div className="ps-cat-right">
            <span className="ps-cat-desc">{category.description}</span>
            <svg
              className={`ps-chevron${isExpanded ? ' ps-chevron-open' : ''}`}
              width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </div>
        </button>
        {isExpanded && (
          <div className="ps-table-wrap">
            <WorklistTable
              patients={category.patients}
              onPatientClick={handlePatientClick}
              isAdmin={isAdmin}
              doctors={doctors}
              dhaStaff={dhaStaff}
              onAssignDoctor={handleAssignDoctor}
              onAssignDha={handleAssignDha}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="ps-shell">
      {/* ── Sidebar ── */}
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
          {navItems.map(item => (
            <button
              key={item.id}
              type="button"
              className={`ps-nav-item${activeNav === item.id ? ' ps-nav-active' : ''}`}
              onClick={() => setActiveNav(item.id)}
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
              <span className="ps-user-name">{config.userName || 'Doctor'}</span>
              <span className="ps-user-role">{config.role.replace(/_/g, ' ')}</span>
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
                    onClick={() => { setActiveNav('settings'); setGearOpen(false); }}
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
        {activeNav === 'settings' && <SettingsView config={config} />}
        {activeNav === 'team' && config.role === 'program_admin' && (
          <TeamManagement onStaffApproved={() => setPendingStaffCount(c => Math.max(0, c - 1))} />
        )}
        {activeNav === 'app-settings' && config.role === 'technical_admin' && <SettingsManagement />}

        {/* ── HOME VIEW (technical_admin: system status) ── */}
        {activeNav === 'home' && config.role === 'technical_admin' && (
          <>
            <header className="ps-topbar">
              <div className="ps-topbar-left">
                <h1 className="ps-page-title">System Status</h1>
                <span className="ps-total-badge">{getTodayLabel()}</span>
              </div>
            </header>
            <SystemStatusDashboard />
          </>
        )}

        {/* ── HOME VIEW (program_admin: support queue) ── */}
        {activeNav === 'home' && config.role === 'program_admin' && (
          <>
            <header className="ps-topbar">
              <div className="ps-topbar-left">
                <h1 className="ps-page-title">Support Queue</h1>
                <span className="ps-total-badge">{getTodayLabel()}</span>
              </div>
            </header>
            <SupportQueueHome patients={patients} onPatientSelect={handleSupportQueueSelect} />
          </>
        )}

        {/* ── HOME VIEW (clinical: today's agenda) ── */}
        {activeNav === 'home' && config.role !== 'program_admin' && config.role !== 'technical_admin' && (
          <>
            <header className="ps-topbar">
              <div className="ps-topbar-left">
                <h1 className="ps-page-title">Today's Agenda</h1>
                <span className="ps-total-badge">{getTodayLabel()}</span>
              </div>
              <div className="ps-topbar-right">
                <button type="button" className="ps-icon-btn" title="Notifications">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                  </svg>
                  {stats.urgent > 0 && <span className="ps-notif-dot">{stats.urgent}</span>}
                </button>
              </div>
            </header>
            <div className="ps-content">
              <DashboardStats stats={stats} onCardClick={handleStatCardClick} />
              <div className="ps-categories">
                {actionableCategories.length === 0 ? (
                  <div className="ps-home-all-stable">
                    <div className="ps-home-stable-banner">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
                      </svg>
                      <span>All {stats.total} patients are stable — no actions required today</span>
                    </div>
                  </div>
                ) : (
                  actionableCategories.map(cat => renderCategorySection(cat))
                )}
              </div>
            </div>
          </>
        )}

        {/* ── PATIENTS VIEW ── */}
        {activeNav === 'patients' && (
          <>
            <header className="ps-topbar">
              <div className="ps-topbar-left">
                <h1 className="ps-page-title">Patient Overview</h1>
                <span className="ps-total-badge">{stats.total} total</span>
                {activeCategoryFilter && (
                  <button
                    type="button"
                    className="ps-filter-clear"
                    onClick={() => setActiveCategoryFilter(null)}
                  >
                    {CLINICAL_STATUS_LABELS[activeCategoryFilter] ?? activeCategoryFilter} ×
                  </button>
                )}
              </div>
              <div className="ps-topbar-right">
                {isAdmin && (
                  <select
                    className="ps-doctor-filter"
                    value={doctorFilterId ?? ''}
                    onChange={e => setDoctorFilterId(e.target.value ? Number(e.target.value) : null)}
                    title="Filter patients by assigned doctor"
                  >
                    <option value="">All doctors</option>
                    {doctors.map(d => (
                      <option key={d.id} value={d.id}>{d.full_name || d.email}</option>
                    ))}
                  </select>
                )}
                {isAdmin && (
                  <select
                    className="ps-doctor-filter"
                    value={dhaFilterId ?? ''}
                    onChange={e => setDhaFilterId(e.target.value ? Number(e.target.value) : null)}
                    title="Filter patients by assigned DHA"
                  >
                    <option value="">All DHAs</option>
                    {dhaStaff.map(d => (
                      <option key={d.id} value={d.id}>{d.full_name || d.email}</option>
                    ))}
                  </select>
                )}
                <div className="ps-search-wrap">
                  <svg className="ps-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                  </svg>
                  <input
                    type="text"
                    placeholder="Search patients..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="ps-search-input"
                  />
                </div>
                <button type="button" className="ps-icon-btn" title="Notifications">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                  </svg>
                  {stats.urgent > 0 && <span className="ps-notif-dot">{stats.urgent}</span>}
                </button>
              </div>
            </header>
            <div className="ps-content">
              <DashboardStats stats={stats} onCardClick={handleStatCardClick} />
              <div className="ps-categories">
                {(activeCategoryFilter
                  ? categories.filter(c => c.id === activeCategoryFilter)
                  : categories
                ).map(cat => renderCategorySection(cat))}
              </div>
            </div>
          </>
        )}

        {/* ── ALERTS VIEW ── */}
        {activeNav === 'alerts' && (
          <>
            <header className="ps-topbar">
              <div className="ps-topbar-left">
                <h1 className="ps-page-title">Alerts</h1>
                <span className="ps-total-badge">{alertPatients.length} patient{alertPatients.length !== 1 ? 's' : ''} with alerts</span>
              </div>
              <div className="ps-topbar-right">
                <button type="button" className="ps-icon-btn" title="Notifications">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                  </svg>
                  {stats.urgent > 0 && <span className="ps-notif-dot">{stats.urgent}</span>}
                </button>
              </div>
            </header>
            <div className="ps-content">
              {alertPatients.length === 0 ? (
                <div className="ps-home-all-stable">
                  <div className="ps-home-stable-banner">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
                    </svg>
                    <span>No active alerts — all patients are within safe ranges</span>
                  </div>
                </div>
              ) : (
                <div className="ps-alerts-list">
                  {/* Critical patients first */}
                  {alertPatients.filter(p => p.alerts.critical > 0).length > 0 && (
                    <div className="ps-cat ps-cat-urgent">
                      <div className="ps-alerts-section-header ps-alerts-critical-header">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                        </svg>
                        Critical Alerts
                        <span className="ps-alerts-count">{alertPatients.filter(p => p.alerts.critical > 0).length}</span>
                      </div>
                      <div className="ps-table-wrap">
                        <WorklistTable
                          patients={alertPatients.filter(p => p.alerts.critical > 0)}
                          onPatientClick={handlePatientClick}
                        />
                      </div>
                    </div>
                  )}
                  {/* Warning-only patients */}
                  {alertPatients.filter(p => p.alerts.critical === 0 && p.alerts.warning > 0).length > 0 && (
                    <div className="ps-cat ps-cat-needs_review">
                      <div className="ps-alerts-section-header ps-alerts-warning-header">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                          <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                        </svg>
                        Warning Alerts
                        <span className="ps-alerts-count">{alertPatients.filter(p => p.alerts.critical === 0 && p.alerts.warning > 0).length}</span>
                      </div>
                      <div className="ps-table-wrap">
                        <WorklistTable
                          patients={alertPatients.filter(p => p.alerts.critical === 0 && p.alerts.warning > 0)}
                          onPatientClick={handlePatientClick}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── ANALYTICS placeholder ── */}
        {activeNav === 'analytics' && (
          <>
            <header className="ps-topbar">
              <div className="ps-topbar-left">
                <h1 className="ps-page-title">Analytics</h1>
              </div>
            </header>
            <div className="ps-content">
              <div className="ps-coming-soon">Coming soon</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default PatientSelection;
