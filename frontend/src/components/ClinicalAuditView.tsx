import React, { useState, useEffect } from 'react';
import { fetchClinicalAudit, type ClinicalAuditData } from '../services/healthMetricsApi';
import { logger } from '../utils/logger';
import './ClinicalAuditView.css';

interface ClinicalAuditViewProps {
  userId: string;
  onBack?: () => void;
}

const ClinicalAuditView: React.FC<ClinicalAuditViewProps> = ({ userId }) => {
  const [data, setData] = useState<ClinicalAuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{ type: string; message: string } | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setErrorState(null);
        const result = await fetchClinicalAudit(userId);
        if (result.status === 'no_data' || result.status === 'insufficient_data') {
          setErrorState({ type: result.status, message: result.message || '' });
          return;
        }
        setData(result);
      } catch (err: any) {
        logger.error('Clinical audit fetch failed:', err);
        setErrorState({ type: 'network', message: 'Could not reach the server. Please refresh.' });
      } finally {
        setLoading(false);
      }
    })();
  }, [userId]);

  if (loading) return (
    <div className="ca-shell ca-loading">
      <div className="ca-spinner" />
      <p className="ca-loading-title">Synthesising 360° Metabolic Audit</p>
      <p className="ca-loading-sub">Correlating glycemic data across CGM sensor sessions…</p>
    </div>
  );

  if (errorState) {
    const icon = errorState.type === 'no_data' ? '🩺' : errorState.type === 'insufficient_data' ? '⚠️' : '📡';
    const titles: Record<string, string> = { no_data: 'No CGM Sessions Found', insufficient_data: 'Insufficient Coverage', network: 'Connection Error', server: 'Server Error' };
    return (
      <div className="ca-shell ca-empty-shell">
        <div className="ca-empty-card">
          <span className="ca-empty-icon">{icon}</span>
          <h2>{titles[errorState.type] ?? 'Error'}</h2>
          <p>{errorState.message}</p>
          <button className="ca-retry-btn" onClick={() => window.location.reload()}>Retry</button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { summary, sessions, comparison, correlations, medicationDelta } = data;
  const validSessions = sessions.filter(s => s.metrics !== null);
  const { baseline, recent } = comparison;

  const tirGrade = (t: number) => t >= 70 ? 'good' : t >= 50 ? 'warn' : 'bad';
  const fmt = (n: number, d = 1) => n.toFixed(d);
  const sign = (n: number) => n > 0 ? '+' : '';

  return (
    <div className="ca-shell">

      {/* ── Header ── */}
      <div className="ca-header">
        <div className="ca-header-left">
          <div className="ca-badge-row">
            <span className="ca-badge ca-badge-audit">360° METABOLIC AUDIT</span>
            <span className="ca-badge ca-badge-sessions">{summary.sessionCount} SENSOR SESSIONS</span>
          </div>
          <h1 className="ca-title">Glycemic Reversal Synthesis</h1>
          <p className="ca-subtitle">{summary.baselineLabel} <span className="ca-date-range">({summary.baselineDates})</span> → {summary.recentLabel} <span className="ca-date-range">({summary.recentDates})</span></p>
        </div>
        <div className="ca-header-kpis">
          <KPIChip label="TIR Δ" value={`${sign(comparison.deltaTir)}${fmt(comparison.deltaTir)}%`} good={comparison.deltaTir > 0} />
          <KPIChip label="GMI Δ" value={`${sign(comparison.deltaGmi)}${fmt(comparison.deltaGmi, 2)}%`} good={comparison.deltaGmi < 0} />
          <KPIChip label="Audit" value={new Date(summary.auditDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} neutral />
        </div>
      </div>

      {/* ── Session Cards ── */}
      <div className="ca-section-label">CGM WEAR WINDOWS</div>
      <div className="ca-sessions-grid">
        {sessions.map((s, i) => {
          const m = s.metrics;
          const tir = m?.tirPct ?? 0;
          const grade = m ? tirGrade(tir) : 'bad';
          const isActive = i === activeIdx;
          const r = 46;
          const circ = 2 * Math.PI * r;
          const offset = m ? circ * (1 - tir / 100) : circ;

          return (
            <button
              key={i}
              className={`ca-session-card ca-session-${grade} ${isActive ? 'ca-session-active' : ''}`}
              onClick={() => setActiveIdx(i)}
            >
              <div className="ca-session-top">
                <div className="ca-session-num">Sensor {i + 1}</div>
                <div className={`ca-session-status-dot ca-dot-${m ? 'ok' : 'low'}`} />
              </div>
              <div className="ca-ring-wrap">
                <svg width="108" height="108" viewBox="0 0 108 108">
                  <circle cx="54" cy="54" r={r} fill="none" stroke="#E8EEF4" strokeWidth="7" />
                  <circle
                    cx="54" cy="54" r={r} fill="none"
                    stroke={grade === 'good' ? '#059669' : grade === 'warn' ? '#D97706' : '#DC2626'}
                    strokeWidth="7"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    strokeLinecap="round"
                    transform="rotate(-90 54 54)"
                  />
                  <text x="54" y="50" textAnchor="middle" fontSize="20" fontWeight="800" fill={m ? '#0F172A' : '#94A3B8'} fontFamily="Inter,system-ui,sans-serif">
                    {m ? `${tir}%` : '—'}
                  </text>
                  <text x="54" y="66" textAnchor="middle" fontSize="10" fontWeight="600" fill="#94A3B8" fontFamily="Inter,system-ui,sans-serif" letterSpacing="1">
                    TIR
                  </text>
                </svg>
              </div>
              <div className="ca-session-dates">{fmtDate(s.start)} – {fmtDate(s.end)}</div>
              <div className="ca-session-serial">{s.serial}</div>
              {m ? (
                <div className="ca-session-pills">
                  <span className="ca-pill">GMI {m.gmi}%</span>
                  <span className="ca-pill">CV {m.cvPct}%</span>
                  <span className="ca-pill">Avg {m.avg}</span>
                </div>
              ) : (
                <div className="ca-session-low-cov">⚠ Low coverage</div>
              )}
            </button>
          );
        })}

        {/* Trend Panel */}
        {validSessions.length >= 2 && (
          <div className="ca-trend-panel">
            <div className="ca-trend-label">SESSION ΔELTA</div>
            <TrendStat label="TIR" delta={comparison.deltaTir} unit="%" invertGood={false} />
            <TrendStat label="GMI" delta={comparison.deltaGmi} unit="%" invertGood={true} />
            <TrendStat label="CV%" delta={comparison.deltaCv} unit="%" invertGood={true} />
            <TrendStat label="TBR" delta={comparison.deltaTbr} unit="%" invertGood={true} />
          </div>
        )}
      </div>

      {/* ── Main content (only if ≥2 valid sessions) ── */}
      {validSessions.length >= 2 ? (
        <div className="ca-body-grid">

          {/* Glycemic Progression */}
          <div className="ca-card ca-card-glycemic">
            <div className="ca-card-hd">
              <div className="ca-card-icon">📊</div>
              <div>
                <div className="ca-card-title">Glycemic Progression</div>
                <div className="ca-card-sub">{summary.baselineLabel} → {summary.recentLabel}</div>
              </div>
            </div>
            <div className="ca-metrics-stack">
              <MetricBar label="Time in Range" unit="%" baseline={baseline.tirPct} recent={recent.tirPct} delta={comparison.deltaTir} invertGood={false} target={70} />
              <MetricBar label="GMI (est. HbA1c)" unit="%" baseline={baseline.gmi} recent={recent.gmi} delta={comparison.deltaGmi} invertGood={true} target={6.5} />
              <MetricBar label="Glycemic Variability (CV%)" unit="%" baseline={baseline.cvPct} recent={recent.cvPct} delta={comparison.deltaCv} invertGood={true} target={36} />
              <MetricBar label="Below Range (TBR)" unit="%" baseline={baseline.tbrPct} recent={recent.tbrPct} delta={comparison.deltaTbr} invertGood={true} target={4} />
            </div>
            <div className={`ca-narrative ${comparison.deltaTir >= 0 ? 'ca-narrative-pos' : 'ca-narrative-neg'}`}>
              TIR {comparison.deltaTir >= 0 ? 'improved' : 'declined'} by <strong>{Math.abs(comparison.deltaTir)}%</strong>
              {comparison.deltaGmi < 0 && <>, GMI dropped by <strong>{Math.abs(comparison.deltaGmi)}%</strong></>}
              {' '}— indicating a <strong>{comparison.deltaTir >= 0 ? 'positive' : 'negative'}</strong> glycemic trajectory.
            </div>
          </div>

          {/* Lifestyle Coupling */}
          <div className="ca-card ca-card-lifestyle">
            <div className="ca-card-hd">
              <div className="ca-card-icon">⚡</div>
              <div>
                <div className="ca-card-title">Metabolic Fuel Coupling</div>
                <div className="ca-card-sub">Lifestyle vs Glycemic Response</div>
              </div>
            </div>
            <div className="ca-lifestyle-grid">
              <div className="ca-lifestyle-stat">
                <div className="ca-ls-label">STEPS / DAY</div>
                <div className="ca-ls-compare">
                  <span className="ca-ls-base">{(correlations.baselineSteps ?? 0).toLocaleString()}</span>
                  <span className="ca-ls-arrow">→</span>
                  <span className="ca-ls-recent">{(correlations.recentSteps ?? 0).toLocaleString()}</span>
                </div>
                <span className={`ca-ls-delta ${correlations.activityDelta >= 0 ? 'ca-delta-pos' : 'ca-delta-neg'}`}>
                  {sign(correlations.activityDelta)}{correlations.activityDelta.toLocaleString()} steps
                </span>
              </div>
              <div className="ca-lifestyle-stat">
                <div className="ca-ls-label">CARBS / DAY</div>
                <div className="ca-ls-compare">
                  <span className="ca-ls-base">{correlations.baselineCarbs ?? 0}g</span>
                  <span className="ca-ls-arrow">→</span>
                  <span className="ca-ls-recent">{correlations.recentCarbs ?? 0}g</span>
                </div>
                <span className={`ca-ls-delta ${correlations.carbDelta <= 0 ? 'ca-delta-pos' : 'ca-delta-neg'}`}>
                  {sign(correlations.carbDelta)}{correlations.carbDelta}g carbs
                </span>
              </div>
            </div>
            {correlations.insight && (
              <div className="ca-insight-box">
                <div className="ca-insight-label">CLINICAL INSIGHT</div>
                <p>{correlations.insight}</p>
              </div>
            )}
            {(correlations.correlationSteps !== 0 || correlations.correlationCarbs !== 0) && (
              <div className="ca-corr-row">
                <div className="ca-corr-item">
                  <span className="ca-corr-label">Steps↔TIR Spearman r</span>
                  <span className="ca-corr-val">{correlations.correlationSteps}</span>
                </div>
                <div className="ca-corr-item">
                  <span className="ca-corr-label">Carbs↔TIR Spearman r</span>
                  <span className="ca-corr-val">{correlations.correlationCarbs}</span>
                </div>
              </div>
            )}
          </div>

          {/* Medication Displacement */}
          <div className="ca-card ca-card-med ca-card-full">
            <div className="ca-card-hd">
              <div className="ca-card-icon">💊</div>
              <div>
                <div className="ca-card-title">Medication Displacement</div>
                <div className="ca-card-sub">Tapering correlated with glycemic reversal</div>
              </div>
            </div>
            {medicationDelta.length > 0 ? (
              <div className="ca-med-grid">
                {medicationDelta.map((m, i) => (
                  <div key={i} className="ca-med-item">
                    <div className="ca-med-accent" />
                    <div className="ca-med-body">
                      <div className="ca-med-date">{new Date(m.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                      <div className="ca-med-name">{m.med}</div>
                      <div className="ca-med-change">{m.change}</div>
                      <div className="ca-med-reason">{m.reason}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="ca-med-empty">No medication changes recorded across sensor sessions.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="ca-single-notice">
          <div>🔬</div>
          <h3>Single Valid Session</h3>
          <p>Comparative analysis requires ≥2 completed sensor wear windows. Session metrics are shown in the timeline above.</p>
        </div>
      )}

      <div className="ca-footer">⚠️ Specialist Use Only — Synthesised from {summary.sessionCount} CGM sensor session{summary.sessionCount !== 1 ? 's' : ''}. For clinical decision support only, not for autonomous clinical action.</div>
    </div>
  );
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const fmtDate = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const KPIChip: React.FC<{ label: string; value: string; good?: boolean; neutral?: boolean }> = ({ label, value, good, neutral }) => (
  <div className={`ca-kpi-chip ${neutral ? 'ca-kpi-neutral' : good ? 'ca-kpi-good' : 'ca-kpi-bad'}`}>
    <span className="ca-kpi-label">{label}</span>
    <span className="ca-kpi-value">{value}</span>
  </div>
);

const TrendStat: React.FC<{ label: string; delta: number; unit: string; invertGood: boolean }> = ({ label, delta, unit, invertGood }) => {
  const isGood = invertGood ? delta < 0 : delta > 0;
  const color = delta === 0 ? '#94A3B8' : isGood ? '#059669' : '#DC2626';
  const arrow = delta === 0 ? '–' : delta > 0 ? '↑' : '↓';
  return (
    <div className="ca-trend-stat">
      <span className="ca-trend-arrow" style={{ color }}>{arrow}</span>
      <span className="ca-trend-val" style={{ color }}>{delta > 0 ? '+' : ''}{delta.toFixed(1)}{unit}</span>
      <span className="ca-trend-name">{label}</span>
    </div>
  );
};

const MetricBar: React.FC<{
  label: string; unit: string; baseline: number; recent: number;
  delta: number; invertGood: boolean; target: number;
}> = ({ label, unit, baseline, recent, delta, invertGood, target }) => {
  const isGood = invertGood ? delta < 0 : delta > 0;
  const max = Math.max(baseline, recent, target) * 1.15;
  const baseW = (baseline / max) * 100;
  const recW = (recent / max) * 100;
  const targetW = (target / max) * 100;

  return (
    <div className="ca-metric-bar-row">
      <div className="ca-mb-header">
        <span className="ca-mb-label">{label}</span>
        <div className="ca-mb-values">
          <span className="ca-mb-base">{baseline}{unit}</span>
          <span className="ca-mb-arrow">→</span>
          <span className="ca-mb-recent">{recent}{unit}</span>
          <span className={`ca-mb-delta ${isGood ? 'ca-delta-pos' : delta === 0 ? '' : 'ca-delta-neg'}`}>
            {delta > 0 ? '+' : ''}{delta.toFixed(1)}{unit}
          </span>
        </div>
      </div>
      <div className="ca-bar-track">
        <div className="ca-bar-base" style={{ width: `${baseW}%` }} />
        <div className={`ca-bar-recent ca-bar-${isGood ? 'good' : 'bad'}`} style={{ width: `${recW}%` }} />
        <div className="ca-bar-target" style={{ left: `${targetW}%` }} title={`Target: ${target}${unit}`} />
      </div>
    </div>
  );
};

export default ClinicalAuditView;
