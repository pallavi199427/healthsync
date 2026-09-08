import { useState, useEffect } from 'react';
import { Patient, DashboardConfig } from '../types';
import { HEALTH_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import { fetchClinicalAudit, type ClinicalAuditSession } from '../services/healthMetricsApi';
import './ProgressView.css';

interface ProgressViewProps {
  patient: Patient;
  config: DashboardConfig;
  onBack: () => void;
}

interface MetricItem {
  label: string;
  unit: string;
  current: number;
  weekly_delta: number;
  trend: 'up' | 'down' | 'stable';
  values: number[];
  explanation: string;
}

interface MedicationItem {
  name: string;
  baseline_dose: string;
  current_dose: string;
  reduction_percent: number;
  status: 'reduced' | 'stable' | 'increased';
}

interface NextStep {
  urgency: 'high' | 'medium' | 'low';
  action: string;
}

interface TimelineEvent {
  date: string;
  type: 'milestone' | 'medication_change' | 'biomarker' | 'prediction';
  description: string;
}

interface ReversalScore {
  total: number;
  glycemic: { score: number; max: number };
  weight_loss: { score: number; max: number };
  medication: { score: number; max: number };
  cgm_quality: { score: number; max: number };
  band: 'early' | 'progressing' | 'moderate' | 'strong';
  band_label: string;
}

interface ProgressData {
  no_data?: boolean;
  user: { name: string; program_day: number | null; phase: string | null; phase_description: string | null };
  dates?: string[];
  weekly_change_description?: string;
  glucose_dynamics?: Record<string, MetricItem>;
  body_composition?: Record<string, MetricItem>;
  metabolic_fuel?: Record<string, MetricItem>;
  medications?: MedicationItem[];
  next_steps?: NextStep[];
  timeline?: TimelineEvent[];
  reversal_score?: ReversalScore;
}

type SensorWindow = { kind: 'weekly' } | { kind: 'sensor'; idx: number };

interface AuditState {
  sessions: ClinicalAuditSession[];
  isDemo: boolean;
}

const DOWN_IS_GOOD = new Set([
  'hba1c', 'avg_glucose', 'fasting_glucose', 'cv', 'dawn_effect',
  'visceral_fat', 'weight', 'calories',
  'avg', 'gmi', 'cv_pct', 'tbr_pct', 'tar_pct',
]);

const BAND_COLORS: Record<string, string> = {
  early: '#DC2626',
  progressing: '#D97706',
  moderate: '#2563EB',
  strong: '#16A34A',
};

const TL_ICONS: Record<string, string> = {
  milestone: '🏅',
  medication_change: '💊',
  biomarker: '📊',
  prediction: '🔮',
};

const EVIDENCE = [
  { domain: 'Glycemic', authors: 'ADA / EASD / Diabetes UK, Diabetes Care 2021', finding: 'HbA1c < 6.5% off all glucose-lowering medications for ≥3 months defines T2D remission.' },
  { domain: 'Weight Loss', authors: 'Lean et al., The Lancet 2018', finding: '≥10% body weight loss associated with 46–68% remission rate at 1 year.' },
  { domain: 'Medication', authors: 'Still et al., Lancet Diabetes & Endocrinology 2014', finding: 'Medication burden is among the strongest predictors of remission probability.' },
  { domain: 'CGM Quality', authors: 'Danne et al., Diabetes Care 2019', finding: 'TIR ≥70% is the consensus target; every 10% TIR ≈ 0.6% HbA1c reduction.' },
];

function fmt(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return String(v);
}

function deltaClass(key: string, trend: string): string {
  if (trend === 'stable') return 'pv-delta--neutral';
  const down = DOWN_IS_GOOD.has(key);
  if (trend === 'down') return down ? 'pv-delta--good' : 'pv-delta--bad';
  return down ? 'pv-delta--bad' : 'pv-delta--good';
}

function deltaLabel(delta: number, trend: string): string {
  const abs = Math.abs(delta ?? 0);
  const d = Number.isFinite(abs) ? abs : 0;
  if (trend === 'up') return `▲${d}`;
  if (trend === 'down') return `▼${d}`;
  return `—`;
}

function fmtPillDate(iso: string): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1]}`;
}

// TIR bar: colour-coded horizontal bar showing TIR / TAR / TBR breakdown
function TIRBar({ tir, tar, tbr }: { tir: number; tar: number; tbr: number }) {
  const inRange = Math.round(tir);
  const above   = Math.round(tar);
  const below   = Math.min(Math.round(tbr), 100 - inRange - above);
  const tirColor = tir >= 70 ? '#16A34A' : tir >= 50 ? '#D97706' : '#DC2626';
  return (
    <div className="pv-tir-wrap">
      <div className="pv-tir-bar">
        {below > 0  && <div className="pv-tir-seg pv-tir-below"  style={{ width: `${below}%`   }} title={`TBR ${below}%`} />}
        {inRange > 0 && <div className="pv-tir-seg pv-tir-inrange" style={{ width: `${inRange}%`, background: tirColor }} title={`TIR ${inRange}%`} />}
        {above > 0  && <div className="pv-tir-seg pv-tir-above"  style={{ width: `${above}%`   }} title={`TAR ${above}%`} />}
      </div>
      <div className="pv-tir-labels">
        <span className="pv-tir-lbl pv-tir-lbl--below">TBR {below}%</span>
        <span className="pv-tir-lbl pv-tir-lbl--inrange" style={{ color: tirColor }}>TIR {inRange}%</span>
        <span className="pv-tir-lbl pv-tir-lbl--above">TAR {above}%</span>
      </div>
    </div>
  );
}

function Sparkline({ values, good }: { values: number[]; good: boolean }) {
  const valid = (values ?? []).filter(v => v != null && Number.isFinite(v));
  if (valid.length < 2) return <div className="pv-spark-empty" />;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const range = max - min || 1;
  const W = 64, H = 22;
  const pts = valid.map((v, i) => {
    const x = (i / (valid.length - 1)) * W;
    const y = H - ((v - min) / range) * (H - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const color = good ? '#16A34A' : '#3B82F6';
  return (
    <svg width={W} height={H} className="pv-spark">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MetricRow({ metricKey, metric }: { metricKey: string; metric: MetricItem }) {
  const isGood = DOWN_IS_GOOD.has(metricKey) ? metric.trend === 'down' : metric.trend === 'up';
  return (
    <div className="pv-metric-row">
      <div className="pv-metric-left">
        <span className="pv-metric-label">{metric.label}</span>
        <span className="pv-metric-unit">{metric.unit}</span>
      </div>
      <div className="pv-metric-center">
        <Sparkline values={metric.values} good={isGood} />
      </div>
      <div className="pv-metric-right">
        <span className="pv-metric-value">{fmt(metric.current)}</span>
        <span className={`pv-delta ${deltaClass(metricKey, metric.trend)}`}>
          {deltaLabel(metric.weekly_delta, metric.trend)}
        </span>
      </div>
    </div>
  );
}

function gmiInterpretation(gmi: number): { label: string; cls: string } {
  if (gmi < 5.7) return { label: 'Normal', cls: 'pv-gmi--normal' };
  if (gmi < 6.5) return { label: 'Pre-diabetic', cls: 'pv-gmi--pre' };
  return { label: 'Diabetic', cls: 'pv-gmi--diabetic' };
}

function SensorMetricRow({ rowKey, label, unit, value, prevVal, prevLabel, tag }: {
  rowKey: string; label: string; unit: string; value: number; prevVal: number | null;
  prevLabel?: string; tag?: React.ReactNode;
}) {
  const delta = prevVal !== null ? +(value - prevVal).toFixed(1) : null;
  const trend: 'up' | 'down' | 'stable' = delta === null || delta === 0 ? 'stable' : delta > 0 ? 'up' : 'down';
  const deltaText = delta === null
    ? 'first'
    : `${deltaLabel(delta, trend)}${prevLabel ? ` vs ${prevLabel}` : ''}`;
  return (
    <div className="pv-metric-row">
      <div className="pv-metric-left">
        <span className="pv-metric-label">{label}</span>
        <span className="pv-metric-unit">{unit}</span>
      </div>
      <div className="pv-metric-center pv-metric-center--sensor">
        {tag}
      </div>
      <div className="pv-metric-right">
        <span className="pv-metric-value">{value.toFixed(1)}</span>
        <span className={`pv-delta ${delta === null ? 'pv-delta--neutral' : deltaClass(rowKey, trend)}`}>
          {deltaText}
        </span>
      </div>
    </div>
  );
}

function SensorPanel({ sessions, idx }: { sessions: ClinicalAuditSession[]; idx: number }) {
  const session = sessions[idx];
  const prev = idx > 0 ? sessions[idx - 1] : null;
  const m = session?.metrics;

  if (!m) return <div className="pv-sensor-no-data">⚠ Insufficient CGM data for this sensor window (&lt;70% coverage)</div>;

  const pm = prev?.metrics ?? null;
  const prevLabel = prev ? `S${idx}` : undefined;
  const gmiTag = <span className={`pv-gmi-tag ${gmiInterpretation(m.gmi).cls}`}>{gmiInterpretation(m.gmi).label}</span>;

  return (
    <>
      {/* TIR visual — most important metric, shown prominently */}
      <div className="pv-tir-section">
        <TIRBar tir={m.tir_pct} tar={m.tar_pct} tbr={m.tbr_pct} />
        <div className="pv-tir-meta">
          <span>{fmtPillDate(session.start)} – {fmtPillDate(session.end)}</span>
          <span>{m.reading_count.toLocaleString()} readings</span>
        </div>
      </div>

      <SensorMetricRow rowKey="avg"     label="Avg Glucose"          unit="mg/dL" value={m.avg}      prevVal={pm?.avg      ?? null} prevLabel={prevLabel} />
      <SensorMetricRow rowKey="gmi"     label="GMI (HbA1c est.)"     unit="%"     value={m.gmi}      prevVal={pm?.gmi      ?? null} prevLabel={prevLabel} tag={gmiTag} />
      <SensorMetricRow rowKey="cv_pct"  label="Glucose Variability"  unit="CV%"   value={m.cv_pct}   prevVal={pm?.cv_pct   ?? null} prevLabel={prevLabel} />
      <SensorMetricRow rowKey="tbr_pct" label="Time Below Range"      unit="TBR%"  value={m.tbr_pct}  prevVal={pm?.tbr_pct  ?? null} prevLabel={prevLabel} />
      <SensorMetricRow rowKey="tar_pct" label="Time Above Range"      unit="TAR%"  value={m.tar_pct}  prevVal={pm?.tar_pct  ?? null} prevLabel={prevLabel} />
    </>
  );
}

function ScoreRing({ score, color }: { score: number; color: string }) {
  const r = 28, cx = 32, cy = 32;
  const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;
  return (
    <svg width="64" height="64" viewBox="0 0 64 64">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="5" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth="5"
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" transform="rotate(-90 32 32)" />
      <text x="32" y="37" textAnchor="middle" fill={color} fontSize="14" fontWeight="800">{score}</text>
    </svg>
  );
}

function ReversalScoreCard({ score }: { score: ReversalScore }) {
  const [showEvidence, setShowEvidence] = useState(false);
  const color = BAND_COLORS[score.band] ?? '#2563EB';
  const subScores = [
    { label: 'Glycemic', data: score.glycemic    ?? { score: 0, max: 40 } },
    { label: 'Weight',   data: score.weight_loss ?? { score: 0, max: 30 } },
    { label: 'Meds',     data: score.medication  ?? { score: 0, max: 15 } },
    { label: 'CGM',      data: score.cgm_quality ?? { score: 0, max: 15 } },
  ];
  return (
    <>
      <div className="pv-score-card">
        <div className="pv-score-left">
          <ScoreRing score={score.total ?? 0} color={color} />
          <div>
            <div className="pv-score-band" style={{ color }}>{score.band_label ?? '—'}</div>
            <div className="pv-score-label">Reversal Score</div>
          </div>
        </div>
        <div className="pv-score-subs">
          {subScores.map(({ label, data }) => {
            const pct = data.max > 0 ? Math.round((data.score / data.max) * 100) : 0;
            return (
              <div key={label} className="pv-score-sub">
                <div className="pv-score-sub-header">
                  <span className="pv-score-sub-label">{label}</span>
                  <span className="pv-score-sub-pts" style={{ color }}>{data.score}<span className="pv-score-sub-max">/{data.max}</span></span>
                </div>
                <div className="pv-score-sub-track">
                  <div className="pv-score-sub-fill" style={{ width: `${pct}%`, background: color }} />
                </div>
              </div>
            );
          })}
        </div>
        <button className="pv-score-info-btn" onClick={() => setShowEvidence(v => !v)} title="Evidence basis">ⓘ</button>
      </div>
      {showEvidence && (
        <div className="pv-evidence-panel">
          <div className="pv-evidence-header">Scientific Evidence <button onClick={() => setShowEvidence(false)}>✕</button></div>
          {EVIDENCE.map(ev => (
            <div key={ev.domain} className="pv-evidence-row">
              <span className="pv-ev-domain">{ev.domain}</span>
              <span className="pv-ev-authors">{ev.authors}</span>
              <span className="pv-ev-finding">{ev.finding}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ProgressView({ patient, onBack }: ProgressViewProps) {
  const [data, setData] = useState<ProgressData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditState | null>(null);
  const [sensorWindow, setSensorWindow] = useState<SensorWindow>({ kind: 'weekly' });

  useEffect(() => {
    setLoading(true);
    setError(null);
    setAudit(null);
    setSensorWindow({ kind: 'weekly' });

    (async () => {
      try {
        const [progressData, auditData] = await Promise.all([
          apiFetch<ProgressData>(apiUrl(HEALTH_API_URL, `/health/users/${patient.id}/progress`)),
          fetchClinicalAudit(String(patient.id)).catch(() => null),
        ]);
        setData(progressData);
        if (auditData?.status === 'ok' && auditData.sessions.length > 0) {
          const isDemo = !!(progressData as any).is_demo;
          setAudit({ sessions: auditData.sessions, isDemo });
          if (isDemo || progressData.no_data) {
            setSensorWindow({ kind: 'sensor', idx: auditData.sessions.length - 1 });
          }
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to load progress data');
      } finally {
        setLoading(false);
      }
    })();
  }, [patient.id]);

  const isNoData = data ? !!data.no_data : false;
  const isDemo = audit?.isDemo ?? false;

  return (
    <div className="pv-shell">
      <div className="pv-topbar">
        <button className="pv-back-btn" onClick={onBack} aria-label="Back">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span className="pv-topbar-title">Progress</span>
        {data && (
          <>
            <span className="pv-phase-pill">
              <span className="pv-phase-dot" />
              {data.user.phase} Phase
            </span>
            <span className="pv-day-badge">Day {data.user.program_day}</span>
          </>
        )}
        {audit && audit.sessions.length > 0 && (
          <span className="pv-historical-badge">Historical CGM · {audit.sessions.length} sensor{audit.sessions.length > 1 ? 's' : ''}</span>
        )}
      </div>

      <div className="pv-scroll">
        {loading && <div className="pv-loading"><div className="pv-spinner" />Loading…</div>}
        {error && <div className="pv-error">⚠ {error}</div>}

        {/* No data state — only when no sensor is selected */}
        {data && !loading && isNoData && sensorWindow.kind === 'weekly' && (
          <div className="pv-nodata">
            <div className="pv-nodata-icon">📊</div>
            <div className="pv-nodata-title">No recent sync data</div>
            <div className="pv-nodata-sub">
              {data.user.name} has no recent CGM, body metrics, or nutrition data.
              {audit && audit.sessions.length > 0 && (
                <> Select a historical sensor window below to review CGM data.</>
              )}
            </div>
            {audit && audit.sessions.length > 0 && (
              <div className="pv-nodata-sessions">
                {audit.sessions.map((s, i) => (
                  <button
                    key={i}
                    className="pv-nodata-session-btn"
                    onClick={() => setSensorWindow({ kind: 'sensor', idx: i })}
                  >
                    <span>Sensor {i + 1}</span>
                    <span>{fmtPillDate(s.start)} – {fmtPillDate(s.end)}</span>
                    {s.metrics && <span className="pv-nodata-tir">TIR {s.metrics.tir_pct}%</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {data && !loading && (!isNoData || sensorWindow.kind === 'sensor') && (
          <div className="pv-body">
            {/* ── Left column ── */}
            <div className="pv-col-left">
              {data.reversal_score && !isNoData && <ReversalScoreCard score={data.reversal_score} />}

              {/* Phase summary — always shown, even in no-data sensor view */}
              <div className="pv-panel">
                <div className="pv-panel-title">Patient</div>
                <div className="pv-summary-row">
                  <span className="pv-summary-key">Name</span>
                  <span className="pv-summary-val">{data.user.name}</span>
                </div>
                <div className="pv-summary-row">
                  <span className="pv-summary-key">Program Day</span>
                  <span className="pv-summary-val">{data.user.program_day ?? '—'}</span>
                </div>
                {data.user.phase && (
                  <div className="pv-summary-row">
                    <span className="pv-summary-key">Phase</span>
                    <span className="pv-summary-val">{data.user.phase}</span>
                  </div>
                )}
                {data.user.phase_description && (
                  <div className="pv-summary-row pv-summary-row--desc">
                    <span className="pv-summary-desc">{data.user.phase_description}</span>
                  </div>
                )}
              </div>

              {/* Medications — hide if demo (not this patient's real meds) */}
              {!isDemo && data.medications?.length > 0 && (
                <div className="pv-panel">
                  <div className="pv-panel-title">Medications</div>
                  {data.medications.map((med) => (
                    <div key={med.name} className="pv-med-row">
                      <div className="pv-med-name">{med.name}</div>
                      <div className="pv-med-doses">
                        <span className="pv-med-baseline">{med.baseline_dose}</span>
                        <span className="pv-med-arrow">→</span>
                        <span className="pv-med-current">{med.current_dose}</span>
                      </div>
                      <span className={`pv-status-pill pv-status-${med.status}`}>
                        {med.reduction_percent > 0 ? `↓${med.reduction_percent}%` : med.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Timeline — hide if demo */}
              {!isDemo && data.timeline?.length > 0 && (
                <div className="pv-panel">
                  <div className="pv-panel-title">Timeline</div>
                  <div className="pv-timeline">
                    {data.timeline.map((ev, i) => (
                      <div key={i} className="pv-tl-item">
                        <div className={`pv-tl-dot pv-tl-dot--${ev.type}`}>{TL_ICONS[ev.type]}</div>
                        <div className="pv-tl-body">
                          <div className="pv-tl-date">{ev.date} <span className={`pv-tl-type pv-ttype-${ev.type}`}>{ev.type.replace('_', ' ')}</span></div>
                          <div className="pv-tl-desc">{ev.description}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* If demo, show a note about what the data represents */}
              {isDemo && audit && (
                <div className="pv-panel">
                  <div className="pv-panel-title">Data Coverage</div>
                  {audit.sessions.map((s, i) => (
                    <div key={i} className="pv-coverage-row">
                      <div className="pv-coverage-label">Sensor {i + 1}</div>
                      <div className="pv-coverage-dates">{fmtPillDate(s.start)} – {fmtPillDate(s.end)}</div>
                      <div className={`pv-coverage-tir ${!s.metrics ? 'pv-coverage-tir--na' : s.metrics.tir_pct >= 70 ? 'pv-coverage-tir--good' : 'pv-coverage-tir--warn'}`}>
                        {s.metrics ? `TIR ${s.metrics.tir_pct}%` : 'No data'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ── Right column ── */}
            <div className="pv-col-right">

              {/* CGM sensor window selector */}
              {audit && audit.sessions.length > 0 && (
                <div className="pv-sensor-strip-wrap">
                  <div className="pv-sensor-strip-label">CGM Sensor Windows</div>
                  <div className="pv-sensor-strip">
                    <button
                      className={`pv-sensor-pill ${sensorWindow.kind === 'weekly' ? 'pv-sensor-pill--active' : ''}`}
                      onClick={() => setSensorWindow({ kind: 'weekly' })}
                    >
                      <span className="pv-pill-title">Weekly View</span>
                      <span className="pv-pill-sub">Rolling 7 wks</span>
                    </button>
                    {audit.sessions.map((s, i) => {
                      const isActive = sensorWindow.kind === 'sensor' && sensorWindow.idx === i;
                      const tir = s.metrics?.tir_pct;
                      const tirColor = !tir ? '#94A3B8' : tir >= 70 ? '#16A34A' : tir >= 50 ? '#D97706' : '#DC2626';
                      return (
                        <button
                          key={i}
                          className={`pv-sensor-pill ${isActive ? 'pv-sensor-pill--active' : ''} ${!s.metrics ? 'pv-sensor-pill--no-data' : ''}`}
                          onClick={() => setSensorWindow({ kind: 'sensor', idx: i })}
                        >
                          <div className="pv-pill-top">
                            <span className="pv-pill-title">Sensor {i + 1}</span>
                            {tir != null && !isActive && (
                              <span className="pv-pill-tir" style={{ color: tirColor }}>TIR {tir}%</span>
                            )}
                          </div>
                          <span className="pv-pill-sub">{fmtPillDate(s.start)} – {fmtPillDate(s.end)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Glucose Dynamics */}
              <div className="pv-panel">
                <div className="pv-panel-title">🩸 Glucose Dynamics</div>
                {sensorWindow.kind === 'sensor' && audit ? (
                  <SensorPanel sessions={audit.sessions} idx={sensorWindow.idx} />
                ) : (
                  Object.entries(data.glucose_dynamics ?? {}).map(([k, m]) => (
                    <MetricRow key={k} metricKey={k} metric={m} />
                  ))
                )}
              </div>

              {/* Body + Metabolic — only in weekly view */}
              {sensorWindow.kind === 'weekly' && (
                <>
                  <div className="pv-panel">
                    <div className="pv-panel-title">⚖️ Body Composition</div>
                    {Object.entries(data.body_composition ?? {}).map(([k, m]) => (
                      <MetricRow key={k} metricKey={k} metric={m} />
                    ))}
                  </div>
                  <div className="pv-panel">
                    <div className="pv-panel-title">⚡ Metabolic Fuel</div>
                    {Object.entries(data.metabolic_fuel ?? {}).map(([k, m]) => (
                      <MetricRow key={k} metricKey={k} metric={m} />
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ProgressView;
