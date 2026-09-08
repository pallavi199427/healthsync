import { PhaseResponse } from '../types';
import './PhaseJourneyTracker.css';

interface Props {
  data: PhaseResponse;
}

const PHASE_META = [
  { phase: 1, label: 'Baseline', sub: 'Assessment & Setup' },
  { phase: 2, label: 'Active Reversal', sub: 'Weight & Metabolic' },
  { phase: 3, label: 'Consolidation', sub: 'Fat & Medication' },
  { phase: 4, label: 'Maintenance', sub: 'Remission Sustained' },
] as const;

const STATUS_LABELS: Record<string, string> = {
  AWAITING_DATA: 'Awaiting Data',
  ON_TRACK: 'On Track',
  FAST_TRACK: 'Fast Track',
  LAGGING: 'Lagging',
  STALLED: 'Stalled',
};

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`pjt-pill pjt-pill-${status.toLowerCase().replace('_', '-')}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 36;
  const circ = 2 * Math.PI * r;
  const filled = (score / 100) * circ;
  return (
    <svg className="pjt-score-ring" width="92" height="92" viewBox="0 0 92 92" aria-label={`Reversal score: ${score}`}>
      <circle cx="46" cy="46" r={r} fill="none" stroke="var(--r365-border)" strokeWidth="7" />
      <circle
        cx="46" cy="46" r={r}
        fill="none"
        stroke={score >= 75 ? 'var(--r365-success)' : score >= 50 ? 'var(--r365-brand)' : score >= 25 ? 'var(--r365-warning)' : 'var(--r365-critical)'}
        strokeWidth="7"
        strokeDasharray={`${filled} ${circ}`}
        strokeLinecap="round"
        transform="rotate(-90 46 46)"
      />
      <text x="46" y="43" textAnchor="middle" className="pjt-score-num">{score}</text>
      <text x="46" y="56" textAnchor="middle" className="pjt-score-label">/ 100</text>
    </svg>
  );
}

export default function PhaseJourneyTracker({ data }: Props) {
  const {
    currentPhase, phaseStatus, dataTier, cgmDaysAvailable,
    reversalScore, scoreBreakdown, daysInPhase, daysRemaining,
    hba1cSourceUsed,
  } = data as PhaseResponse & { hba1cSourceUsed?: string };

  const cgmTarget = 14;
  const cgmWindowReady = dataTier === 'EVALUABLE' || dataTier === 'RICHLY_MONITORED';

  return (
    <div className="pjt-root">
      {/* ── Phase Stepper ─── */}
      <div className="pjt-stepper">
        {PHASE_META.map(({ phase, label, sub }, idx) => {
          const state =
            phase < currentPhase ? 'done' :
            phase === currentPhase ? 'active' : 'locked';
          const isLast = idx === PHASE_META.length - 1;

          return (
            <div key={phase} className="pjt-step-wrap">
              <div className={`pjt-step pjt-step-${state}`}>
                {/* connector segment before this node */}
                {idx > 0 && (
                  <div className={`pjt-connector ${state === 'locked' && phase - 1 >= currentPhase ? 'pjt-connector-locked' : 'pjt-connector-done'}`} />
                )}

                <div className="pjt-node-col">
                  <div className={`pjt-node pjt-node-${state}`}>
                    {state === 'active' && <span className="pjt-pulse" />}
                    {state === 'done' && (
                      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
                        <polyline points="1.5,6.5 4.5,9.5 10.5,2.5"
                          stroke="white" strokeWidth="2.2"
                          strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                    {state === 'active' && (
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none" aria-hidden>
                        <circle cx="5" cy="5" r="3" fill="white" />
                      </svg>
                    )}
                    {state === 'locked' && (
                      <svg width="10" height="10" viewBox="0 0 14 14" fill="none" aria-hidden>
                        <rect x="3" y="6" width="8" height="6" rx="1.5" stroke="#94A3B8" strokeWidth="1.5" />
                        <path d="M5 6V4.5a2 2 0 0 1 4 0V6" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    )}
                  </div>

                  <div className="pjt-label-col">
                    <span className={`pjt-phase-num pjt-phase-num-${state}`}>Phase {phase}</span>
                    <span className={`pjt-phase-name pjt-phase-name-${state}`}>{label}</span>
                    <span className="pjt-phase-sub">{sub}</span>

                    {state === 'active' && (
                      <>
                        <StatusPill status={phaseStatus} />
                        <span className="pjt-cgm-hint">
                          {cgmWindowReady
                            ? '14-day CGM window ready ✓'
                            : `CGM Day ${Math.min(cgmDaysAvailable, cgmTarget)}/${cgmTarget}`}
                        </span>
                        {hba1cSourceUsed === 'cgm_derived_gmi' && (
                          <span className="pjt-estimated-badge">HbA1c estimated*</span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* connector segment after this node (except last) */}
                {!isLast && (
                  <div className={`pjt-connector ${state === 'done' ? 'pjt-connector-done' : 'pjt-connector-locked'}`} />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Score + Time Row ─── */}
      <div className="pjt-meta-row">
        <div className="pjt-score-card">
          <ScoreRing score={reversalScore} />
          <div className="pjt-score-breakdown">
            <span className="pjt-breakdown-title">Score Breakdown</span>
            {[
              { key: 'base_pts',   label: 'Phase Base' },
              { key: 'weight_pts', label: 'Weight' },
              { key: 'hba1c_pts',  label: 'HbA1c' },
              { key: 'tir_pts',    label: 'TIR' },
              { key: 'penalty',    label: 'Penalty' },
            ].map(({ key, label }) => {
              const val = scoreBreakdown?.[key] ?? 0;
              const isNeg = val < 0;
              return (
                <div key={key} className="pjt-breakdown-row">
                  <span className="pjt-breakdown-label">{label}</span>
                  <span className={`pjt-breakdown-val ${isNeg ? 'pjt-neg' : val > 0 ? 'pjt-pos' : ''}`}>
                    {val > 0 ? `+${val}` : val}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pjt-time-card">
          <div className="pjt-time-stat">
            <span className="pjt-time-value">{daysInPhase}</span>
            <span className="pjt-time-unit">days in phase</span>
          </div>
          {daysRemaining !== null && (
            <div className="pjt-time-stat">
              <span className={`pjt-time-value ${daysRemaining < 14 ? 'pjt-time-urgent' : ''}`}>
                {daysRemaining}
              </span>
              <span className="pjt-time-unit">days remaining</span>
            </div>
          )}
          {daysRemaining === null && currentPhase === 4 && (
            <div className="pjt-time-stat">
              <span className="pjt-time-value pjt-time-inf">∞</span>
              <span className="pjt-time-unit">maintenance phase</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
