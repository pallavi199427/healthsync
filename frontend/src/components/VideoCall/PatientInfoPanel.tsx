import { useState } from 'react';
import { Patient } from '../../types';
import { ClinicalData, ClinicalNote } from './VideoCallRoom';
import { apiFetch } from '../../services/apiClient';
import { apiUrl, PATIENT_API_URL } from '../../config/apiConfig';
import { logger } from '../../utils/logger';
import './PatientInfoPanel.css';

interface PatientInfoPanelProps {
  patient: Patient;
  isVisible: boolean;
  onClose?: () => void;
  clinicalData: ClinicalData | null;
  clinicalLoading: boolean;
  patientId: string;
}

type TabId = 'overview' | 'metrics' | 'meds' | 'notes' | 'history';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n: number | undefined, unit = ''): string {
  if (n === undefined || n === null || isNaN(n)) return '—';
  return `${n}${unit}`;
}

function fmtDate(iso: string): string {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch { return '—'; }
}

function fmtTime(iso: string): string {
  if (!iso) return '';
  try { return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}

function timeAgo(iso: string): string {
  if (!iso) return '—';
  try {
    const mins = (Date.now() - new Date(iso).getTime()) / 60000;
    if (mins < 1) return 'just now';
    if (mins < 60) return `${Math.round(mins)}m ago`;
    if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
    return `${Math.round(mins / 1440)}d ago`;
  } catch { return '—'; }
}

// "1-0-0" → "Morning · Night" style
function fmtFreq(freq: string): string {
  if (!freq) return '';
  const parts = freq.split('-');
  if (parts.length === 3) {
    const slots = ['Morning', 'Afternoon', 'Night'];
    const active = parts.map((p, i) => parseInt(p) > 0 ? slots[i] : null).filter(Boolean);
    if (active.length) return active.join(' · ');
  }
  return freq;
}

function tirColor(v: number): string {
  return v >= 70 ? '#34d399' : v >= 50 ? '#fbbf24' : '#f87171';
}
function cvColor(v: number): string {
  return v < 36 ? '#34d399' : v <= 40 ? '#fbbf24' : '#f87171';
}
function noteIcon(t: string): string {
  switch (t) {
    case 'medication': return '💊';
    case 'symptom': return '🩺';
    case 'action_item': return '✅';
    default: return '📝';
  }
}

// ─── Micro-components ────────────────────────────────────────────────────────

function Shimmer({ h = 14, w = '100%' }: { h?: number; w?: string }) {
  return <div className="pip-shimmer" style={{ height: h, width: w }} />;
}

function StatRow({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="pip-stat-row">
      <span className="pip-stat-label">{label}</span>
      <span className="pip-stat-value" style={accent ? { color: accent } : undefined}>{value}</span>
    </div>
  );
}

function Divider() {
  return <div className="pip-divider" />;
}

function SectionHead({ title, action }: { title: string; action?: string }) {
  return <div className="pip-section-head"><span>{title}</span>{action && <span className="pip-section-action">{action}</span>}</div>;
}

// ─── SVG Glucose Sparkline ────────────────────────────────────────────────────

function GlucoseSparkline({ readings }: { readings: { timestamp: string; value: number }[] }) {
  if (!readings.length) {
    return <div className="pip-chart-empty">No glucose readings today</div>;
  }

  const W = 320; const H = 88;
  const YMIN = 40; const YMAX = 300;
  const TLO = 70; const THI = 180;

  const sorted = [...readings].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const t0 = new Date(sorted[0].timestamp); t0.setHours(0, 0, 0, 0);

  const px = (ts: string) => ((new Date(ts).getTime() - t0.getTime()) / 86400000) * W;
  const py = (v: number) => H - ((Math.min(Math.max(v, YMIN), YMAX) - YMIN) / (YMAX - YMIN)) * H;

  const bandTop = py(THI);
  const bandBot = py(TLO);
  const pts = sorted.map(r => `${px(r.timestamp).toFixed(1)},${py(r.value).toFixed(1)}`).join(' ');
  const last = sorted[sorted.length - 1];

  // hour labels at 0, 6, 12, 18
  const hourLabels = [0, 6, 12, 18, 24].map(h => ({
    x: (h / 24) * W,
    label: h === 0 ? '12a' : h === 6 ? '6a' : h === 12 ? '12p' : h === 18 ? '6p' : '12a',
  }));

  return (
    <div className="pip-sparkline-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="pip-sparkline" preserveAspectRatio="none">
        {/* target band */}
        <rect x={0} y={bandTop} width={W} height={bandBot - bandTop} fill="rgba(52,211,153,0.08)" />
        <line x1={0} y1={bandTop} x2={W} y2={bandTop} stroke="rgba(52,211,153,0.35)" strokeWidth={0.8} strokeDasharray="4 3" />
        <line x1={0} y1={bandBot} x2={W} y2={bandBot} stroke="rgba(248,113,113,0.35)" strokeWidth={0.8} strokeDasharray="4 3" />
        {/* hour grid */}
        {[6, 12, 18].map(h => (
          <line key={h} x1={(h / 24) * W} y1={0} x2={(h / 24) * W} y2={H} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
        ))}
        {/* glucose line */}
        <polyline points={pts} fill="none" stroke="#60a5fa" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
        {/* latest dot */}
        <circle cx={px(last.timestamp)} cy={py(last.value)} r={3} fill="#fbbf24" />
        {/* latest value label */}
        <text x={Math.min(px(last.timestamp) + 5, W - 30)} y={Math.max(py(last.value) - 5, 10)} fill="#fbbf24" fontSize={9} fontWeight="600">{Math.round(last.value)}</text>
      </svg>
      <div className="pip-sparkline-xaxis">
        {hourLabels.map(h => <span key={h.label}>{h.label}</span>)}
      </div>
      <div className="pip-sparkline-legend">
        <span><span className="pip-legend-swatch" style={{ background: 'rgba(52,211,153,0.5)' }} />70–180 target</span>
        <span><span className="pip-legend-swatch" style={{ background: '#60a5fa' }} />glucose</span>
        <span><span className="pip-legend-swatch" style={{ background: '#fbbf24', borderRadius: '50%' }} />latest</span>
      </div>
    </div>
  );
}

// ─── SVG TIR Bar Chart ────────────────────────────────────────────────────────

function TirBars({ daily }: { daily: { date: string; tir: number }[] }) {
  if (!daily.length) return <div className="pip-chart-empty">No trend data</div>;

  const W = 320; const H = 60;
  const n = daily.length;
  const gap = 2;
  const barW = (W / n) - gap;

  const last7avg = daily.slice(-7).reduce((s, d) => s + d.tir, 0) / Math.min(daily.slice(-7).length, 7);
  const prev7avg = daily.slice(-14, -7).reduce((s, d) => s + d.tir, 0) / Math.max(daily.slice(-14, -7).length, 1);
  const delta = last7avg - prev7avg;
  const trendTxt = delta > 2 ? `↑ ${delta.toFixed(0)}% improving` : delta < -2 ? `↓ ${Math.abs(delta).toFixed(0)}% declining` : '→ stable';
  const trendClr = delta > 2 ? '#34d399' : delta < -2 ? '#f87171' : '#94a3b8';

  return (
    <div>
      <div className="pip-chart-trend" style={{ color: trendClr }}>{trendTxt} (7-day)</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="pip-bar-chart" preserveAspectRatio="none">
        {daily.map((d, i) => {
          const bh = (d.tir / 100) * H;
          return (
            <rect key={d.date} x={i * (W / n) + gap / 2} y={H - bh} width={barW} height={bh}
              fill={tirColor(d.tir)} opacity={0.75} rx={2} />
          );
        })}
        {/* 70% target line */}
        <line x1={0} y1={H * 0.3} x2={W} y2={H * 0.3} stroke="rgba(52,211,153,0.3)" strokeWidth={1} strokeDasharray="4 3" />
      </svg>
      <div className="pip-bar-xaxis">
        {daily.filter((_, i) => i === 0 || i === Math.floor(n / 2) || i === n - 1).map(d => (
          <span key={d.date}>{new Date(d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
        ))}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

const NOTE_TEMPLATES = [
  'Glucose pattern discussed',
  'Medication adherence confirmed',
  'Medication adjusted',
  'Lab test ordered',
  'Follow-up in 2 weeks',
  'Hypoglycemia episodes reported',
  'Diet compliance reviewed',
  'CGM replacement needed',
];

function PatientInfoPanel({ patient, isVisible, clinicalData, clinicalLoading, patientId }: PatientInfoPanelProps) {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [sessionNotes, setSessionNotes] = useState<(ClinicalNote & { isNew?: boolean })[]>([]);
  const [newNote, setNewNote] = useState('');
  const [noteCategory, setNoteCategory] = useState('general');
  const [notePriority, setNotePriority] = useState('normal');
  const [savingNote, setSavingNote] = useState(false);

  if (!isVisible) return null;

  const cd = clinicalData;
  const profile = cd?.profile;
  const metrics = cd?.glucoseMetrics?.overall;
  const vitals = cd?.vitals;
  const allMeds = cd?.medications || [];
  const devices = cd?.devices || [];
  const milestones = (profile?.journey?.milestones || patient.journey?.milestones || [])
    .slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const currentKey = profile?.journey?.currentMilestoneKey || patient.journey?.currentMilestoneKey;

  const latestCGM = devices.find(d => d.type === 'CGM');
  const cgmExpired = latestCGM ? new Date(latestCGM.expiresAt) < new Date() : null;

  // ── Overview Tab ────────────────────────────────────────────────────────────
  const renderOverview = () => (
    <div className="pip-tab-content">

      {/* Demographic row */}
      <div className="pip-demo-row">
        {[
          patient.age ? `${patient.age} yrs` : null,
          profile?.sex ? (profile.sex === 'male' ? 'Male' : profile.sex === 'female' ? 'Female' : profile.sex) : null,
          profile?.weightKg ? `${profile.weightKg} kg` : null,
          profile?.heightCm ? `${Math.round(profile.heightCm)} cm` : null,
          patient.isDiabetic ? 'T2DM' : null,
          profile?.isOnInsulin ? 'On Insulin' : null,
        ].filter(Boolean).map((item, i) => (
          <span key={i} className="pip-demo-chip">{item}</span>
        ))}
      </div>

      {/* CGM status bar — always visible, prominent */}
      {latestCGM && (
        <div className={`pip-cgm-bar ${cgmExpired ? 'expired' : 'active'}`}>
          <span className="pip-cgm-dot" />
          <span>CGM {cgmExpired ? 'Expired' : 'Active'}</span>
          <span className="pip-cgm-id">{latestCGM.deviceId}</span>
          {latestCGM.expiresAt && (
            <span className="pip-cgm-expiry">{cgmExpired ? 'Expired' : 'Expires'} {fmtDate(latestCGM.expiresAt)}</span>
          )}
        </div>
      )}

      <Divider />

      {/* Glucose metrics */}
      <SectionHead title="Glucose (last 14 days)" />
      {clinicalLoading ? (
        <><Shimmer h={40} /><Shimmer h={14} w="60%" /></>
      ) : metrics ? (
        <>
          <div className="pip-metrics-3">
            <div className="pip-metric-block">
              <span className="pip-metric-num" style={{ color: tirColor(metrics.tir) }}>{metrics.tir}<span className="pip-metric-pct">%</span></span>
              <span className="pip-metric-lbl">Time in Range</span>
            </div>
            <div className="pip-metric-block">
              <span className="pip-metric-num" style={{ color: cvColor(metrics.cv) }}>{metrics.cv}<span className="pip-metric-pct">%</span></span>
              <span className="pip-metric-lbl">Variability (CV)</span>
            </div>
            <div className="pip-metric-block">
              <span className="pip-metric-num">{metrics.avgGlucose}</span>
              <span className="pip-metric-lbl">Avg mg/dL</span>
            </div>
          </div>
          <div className="pip-tir-breakdown">
            <span className="pip-tir-tar">▲ TAR {metrics.tar}%</span>
            <span className="pip-tir-tbr">▼ TBR {metrics.tbr}%</span>
            <span className="pip-tir-hba1c">eHbA1c {((metrics.avgGlucose + 46.7) / 28.7).toFixed(1)}%</span>
          </div>
        </>
      ) : (
        <div className="pip-no-data">No glucose data — patient may not have an active CGM</div>
      )}

      <Divider />

      {/* Vitals */}
      <SectionHead title="Vitals" />
      {clinicalLoading ? <Shimmer h={36} /> : (
        <div className="pip-vitals-grid">
          <div className="pip-vital">
            <span className="pip-vital-num">{vitals?.hr ?? '—'}</span>
            <span className="pip-vital-unit">bpm</span>
            <span className="pip-vital-lbl">Heart Rate</span>
          </div>
          <div className="pip-vital">
            <span className="pip-vital-num">{vitals?.bp ? `${vitals.bp.systolic}/${vitals.bp.diastolic}` : '—'}</span>
            <span className="pip-vital-unit">mmHg</span>
            <span className="pip-vital-lbl">Blood Pressure</span>
          </div>
          <div className="pip-vital">
            <span className="pip-vital-num">{vitals?.spo2 ?? '—'}</span>
            <span className="pip-vital-unit">%</span>
            <span className="pip-vital-lbl">SpO₂</span>
          </div>
        </div>
      )}
      {vitals?.lastSyncTime && (
        <div className="pip-sync-time">Last reading {timeAgo(vitals.lastSyncTime)}</div>
      )}

      <Divider />

      {/* Alerts */}
      {(patient.alerts.critical > 0 || patient.alerts.warning > 0) && (
        <>
          <SectionHead title="Alerts" />
          <div className="pip-alerts">
            {patient.alerts.critical > 0 && (
              <div className="pip-alert-item critical">
                <span className="pip-alert-dot" />
                {patient.alerts.critical} Critical Alert{patient.alerts.critical > 1 ? 's' : ''}
              </div>
            )}
            {patient.alerts.warning > 0 && (
              <div className="pip-alert-item warning">
                <span className="pip-alert-dot" />
                {patient.alerts.warning} Warning{patient.alerts.warning > 1 ? 's' : ''}
              </div>
            )}
          </div>
          <Divider />
        </>
      )}

      {/* Phase journey */}
      {milestones.length > 0 && (
        <>
          <SectionHead title="Phase Journey" />
          <div className="pip-journey">
            {milestones.map((m) => {
              const done = m.status === 'COMPLETED';
              const current = m.milestoneKey === currentKey || m.status === 'IN_PROGRESS' || m.status === 'ACTION_REQUIRED';
              return (
                <div key={m.milestoneKey} className={`pip-journey-row ${done ? 'done' : current ? 'current' : 'pending'}`}>
                  <div className="pip-journey-icon">
                    {done ? <svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="7" fill="#059669" /><path d="M4 7l2 2 4-4" stroke="white" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      : current ? <svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="7" fill="#2563eb" /><circle cx="7" cy="7" r="3" fill="white" /></svg>
                        : <svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="none" stroke="#334155" strokeWidth="1.5" /></svg>}
                  </div>
                  <div className="pip-journey-info">
                    <span className="pip-journey-title">{m.title}</span>
                    {done && m.completedAt && <span className="pip-journey-date">{fmtDate(m.completedAt)}</span>}
                    {current && <span className="pip-journey-current">Current</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );

  // ── Metrics Tab ─────────────────────────────────────────────────────────────
  const renderMetrics = () => (
    <div className="pip-tab-content">
      <SectionHead title="Today's Glucose (24h)" />
      {clinicalLoading ? <Shimmer h={100} /> : <GlucoseSparkline readings={cd?.glucoseToday || []} />}

      <Divider />

      <SectionHead title="14-Day TIR Trend" />
      {clinicalLoading ? <Shimmer h={80} /> : <TirBars daily={cd?.glucoseMetrics?.daily || []} />}

      <Divider />

      <SectionHead title="Glucose Metrics" />
      {clinicalLoading ? <><Shimmer /><Shimmer /><Shimmer /></> : metrics ? (
        <div className="pip-stat-table">
          <StatRow label="Time in Range (TIR)" value={`${metrics.tir}%`} accent={tirColor(metrics.tir)} />
          <StatRow label="Above Range (TAR)" value={`${metrics.tar}%`} accent="#fbbf24" />
          <StatRow label="Below Range (TBR)" value={`${metrics.tbr}%`} accent="#f87171" />
          <StatRow label="Avg Glucose" value={`${metrics.avgGlucose} mg/dL`} />
          <StatRow label="Variability (CV)" value={`${metrics.cv}%`} accent={cvColor(metrics.cv)} />
          <StatRow label="Est. HbA1c" value={`${((metrics.avgGlucose + 46.7) / 28.7).toFixed(1)}%`} />
        </div>
      ) : <div className="pip-no-data">No glucose metrics available</div>}

      <Divider />

      <SectionHead title="Vitals" />
      <div className="pip-stat-table">
        {clinicalLoading ? <><Shimmer /><Shimmer /><Shimmer /></> : (
          <>
            <StatRow label="Blood Pressure" value={vitals?.bp ? `${vitals.bp.systolic}/${vitals.bp.diastolic} mmHg` : '—'} />
            <StatRow label="Heart Rate" value={vitals?.hr ? `${vitals.hr} bpm` : '—'} />
            <StatRow label="SpO₂" value={vitals?.spo2 ? `${vitals.spo2}%` : '—'} />
            <StatRow label="Last Reading" value={vitals?.lastSyncTime ? timeAgo(vitals.lastSyncTime) : '—'} />
          </>
        )}
      </div>

      <Divider />

      <SectionHead title="Body" />
      <div className="pip-stat-table">
        {clinicalLoading ? <Shimmer /> : (
          <>
            <StatRow label="Height" value={profile?.heightCm ? `${Math.round(profile.heightCm)} cm` : '—'} />
            <StatRow label="Weight" value={profile?.weightKg ? `${profile.weightKg} kg` : '—'} />
            <StatRow label="BMI" value={profile?.heightCm && profile?.weightKg
              ? `${(profile.weightKg / ((profile.heightCm / 100) ** 2)).toFixed(1)}`
              : '—'} />
          </>
        )}
      </div>
    </div>
  );

  // ── Medications Tab ──────────────────────────────────────────────────────────
  const renderMeds = () => {
    if (clinicalLoading) return <div className="pip-tab-content"><Shimmer /><Shimmer /><Shimmer h={60} /></div>;
    if (!allMeds.length) return <div className="pip-tab-content"><div className="pip-no-data">No medications on record</div></div>;

    const rxList = allMeds.filter(m => m.medicationType !== 'Supplement');
    const suppList = allMeds.filter(m => m.medicationType === 'Supplement');

    const MedGroup = ({ title, meds }: { title: string; meds: typeof allMeds }) => {
      if (!meds.length) return null;
      return (
        <>
          <SectionHead title={`${title} (${meds.length})`} />
          <div className="pip-med-list">
            {meds.map((m, i) => (
              <div key={i} className="pip-med-row">
                <div className="pip-med-main">
                  <span className="pip-med-name">{m.name.trim()}</span>
                  {m.dosage && <span className="pip-med-dosage">{m.dosage}</span>}
                </div>
                {m.frequency && <span className="pip-med-freq">{fmtFreq(m.frequency)}</span>}
              </div>
            ))}
          </div>
        </>
      );
    };

    return (
      <div className="pip-tab-content">
        <MedGroup title="Medications" meds={rxList} />
        {rxList.length > 0 && suppList.length > 0 && <Divider />}
        <MedGroup title="Supplements" meds={suppList} />
      </div>
    );
  };

  // ── Notes Tab ────────────────────────────────────────────────────────────────
  const handleSaveNote = async () => {
    if (!newNote.trim()) return;
    setSavingNote(true);
    try {
      const result = await apiFetch<any>(apiUrl(PATIENT_API_URL, '/dashboard/notes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: parseInt(patientId),
          noteType: noteCategory,
          content: newNote.trim(),
          priority: notePriority,
          createdBy: 'doctor',
        }),
      });
      setSessionNotes(prev => [{
        id: result?.note?.id || Date.now(),
        content: newNote.trim(),
        noteType: noteCategory,
        priority: notePriority,
        createdAt: new Date().toISOString(),
        createdBy: 'doctor',
        isNew: true,
      }, ...prev]);
      setNewNote('');
    } catch (err) {
      logger.error('Failed to save note:', err);
    } finally {
      setSavingNote(false);
    }
  };

  const renderNotes = () => {
    const pastNotes = cd?.pastNotes || [];
    const allNotes = [...sessionNotes, ...pastNotes];

    return (
      <div className="pip-tab-content">
        {/* Composer */}
        <div className="pip-note-composer">
          <div className="pip-note-selects">
            <select className="pip-select" value={noteCategory} onChange={e => setNoteCategory(e.target.value)}>
              <option value="general">General</option>
              <option value="medication">Medication</option>
              <option value="symptom">Symptom</option>
              <option value="action_item">Action Item</option>
            </select>
            <select className="pip-select" value={notePriority} onChange={e => setNotePriority(e.target.value)}>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <textarea
            className="pip-note-textarea"
            placeholder="Type note here, or use a template below…"
            value={newNote}
            onChange={e => setNewNote(e.target.value)}
            rows={3}
          />
          <div className="pip-templates">
            {NOTE_TEMPLATES.map((t, i) => (
              <button key={i} className="pip-template-btn" onClick={() => setNewNote(t)}>{t}</button>
            ))}
          </div>
          <button className="pip-save-btn" onClick={handleSaveNote} disabled={!newNote.trim() || savingNote}>
            {savingNote ? 'Saving…' : 'Save Note'}
          </button>
        </div>

        <Divider />

        <SectionHead title={`Notes (${allNotes.length})`} />
        {allNotes.length === 0 ? (
          clinicalLoading ? <Shimmer /> : <div className="pip-no-data">No notes yet.</div>
        ) : (
          <div className="pip-notes-list">
            {allNotes.map((note, i) => (
              <div key={note.id ?? i} className={`pip-note-item priority-${note.priority}`}>
                <div className="pip-note-meta">
                  <span className="pip-note-icon">{noteIcon(note.noteType)}</span>
                  <span className="pip-note-type">{note.noteType.replace('_', ' ')}</span>
                  {'isNew' in note && note.isNew && <span className="pip-note-new">NEW</span>}
                  <span className="pip-note-when">{fmtDate(note.createdAt)}</span>
                </div>
                <div className="pip-note-body">{note.content}</div>
                <div className="pip-note-by">{note.createdBy}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // ── History Tab ──────────────────────────────────────────────────────────────
  const renderHistory = () => {
    if (clinicalLoading) return (
      <div className="pip-tab-content"><Shimmer h={70} /><Shimmer h={70} /><Shimmer h={70} /></div>
    );

    const appts = cd?.pastAppointments || [];
    const pastNotes = cd?.pastNotes || [];

    // Group notes by date
    const notesByDate: Record<string, ClinicalNote[]> = {};
    const orphanNotes: ClinicalNote[] = [];
    pastNotes.forEach(n => {
      const d = n.createdAt?.split('T')[0];
      if (d && appts.some(a => a.date === d)) {
        (notesByDate[d] = notesByDate[d] || []).push(n);
      } else {
        orphanNotes.push(n);
      }
    });

    if (!appts.length && !pastNotes.length) {
      return <div className="pip-tab-content"><div className="pip-no-data">No past consultations found.</div></div>;
    }

    return (
      <div className="pip-tab-content">
        {appts.length > 0 && (
          <>
            <SectionHead title="Past Consultations" />
            {appts.map((a, i) => (
              <div key={a.appointmentId || i} className="pip-history-item">
                <div className="pip-history-header">
                  <span className="pip-history-date">{fmtDate(a.date)}</span>
                  <span className="pip-history-time">{a.startTime}{a.endTime ? ` – ${a.endTime}` : ''}</span>
                  <span className="pip-history-title">{a.title}</span>
                </div>
                {(notesByDate[a.date] || []).length > 0 ? (
                  <div className="pip-history-notes">
                    {notesByDate[a.date].map((n, ni) => (
                      <div key={ni} className="pip-history-note">
                        <span className="pip-history-note-icon">{noteIcon(n.noteType)}</span>
                        <span>{n.content}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="pip-history-empty">No notes recorded</div>
                )}
              </div>
            ))}
          </>
        )}

        {orphanNotes.length > 0 && (
          <>
            <Divider />
            <SectionHead title="Other Notes" />
            {orphanNotes.map((n, i) => (
              <div key={i} className={`pip-note-item priority-${n.priority}`}>
                <div className="pip-note-meta">
                  <span className="pip-note-icon">{noteIcon(n.noteType)}</span>
                  <span className="pip-note-type">{n.noteType.replace('_', ' ')}</span>
                  <span className="pip-note-when">{fmtDate(n.createdAt)}</span>
                </div>
                <div className="pip-note-body">{n.content}</div>
              </div>
            ))}
          </>
        )}
      </div>
    );
  };

  // ── Tab bar ──────────────────────────────────────────────────────────────────
  const tabs: { id: TabId; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'metrics', label: 'CGM' },
    { id: 'meds', label: `Meds ${allMeds.length ? `(${allMeds.length})` : ''}` },
    { id: 'notes', label: `Notes${sessionNotes.length ? ` (${sessionNotes.length})` : ''}` },
    { id: 'history', label: 'History' },
  ];

  return (
    <div className="pip-panel">
      {/* Header */}
      <div className="pip-header">
        <div className="pip-header-name">{patient.name}</div>
        <div className="pip-header-id">#{patient.id}</div>
      </div>

      {/* Tab bar */}
      <div className="pip-tabs">
        {tabs.map(t => (
          <button key={t.id} className={`pip-tab ${activeTab === t.id ? 'active' : ''}`} onClick={() => setActiveTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="pip-content">
        {activeTab === 'overview' && renderOverview()}
        {activeTab === 'metrics' && renderMetrics()}
        {activeTab === 'meds' && renderMeds()}
        {activeTab === 'notes' && renderNotes()}
        {activeTab === 'history' && renderHistory()}
      </div>
    </div>
  );
}

export default PatientInfoPanel;
