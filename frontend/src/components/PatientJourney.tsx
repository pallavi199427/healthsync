import { useState } from 'react';
import { JourneyMilestone } from '../types';
import './PatientJourney.css';

type Phase = 'onboarding' | 'labprep' | 'lab' | 'monitoring';

const PHASE_CONFIG: { key: Phase; label: string; color: string; soft: string }[] = [
  { key: 'onboarding', label: 'Onboarding', color: '#3E63DD', soft: '#EAEFFD' },
  { key: 'labprep',    label: 'Lab Prep',   color: '#D98C1F', soft: '#FCF1DF' },
  { key: 'lab',        label: 'Lab',        color: '#8A4FE0', soft: '#F1E9FC' },
  { key: 'monitoring', label: 'Monitoring', color: '#0E9C86', soft: '#E2F5F1' },
];

const LOCKED_COLOR = '#E4E7EF';

function getMilestoneSubDetail(ms: JourneyMilestone): string | null {
  const diag = ms.meta?.diagnostic;
  const log  = ms.meta?.logistics;
  const call = ms.meta?.call;

  if (ms.milestoneKey === 'medical_diagnostic' && diag?.appointmentTs && diag.status === 'scheduled') {
    return new Date(diag.appointmentTs).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
  if (ms.milestoneKey === 'medical_diagnostic' && diag?.hba1c) {
    return `HbA1c ${Number(diag.hba1c).toFixed(1)}%`;
  }
  if (ms.milestoneKey === 'logistics' && log?.shipmentId) {
    return `#${log.shipmentId}`;
  }
  if (ms.milestoneKey === 'welcome_call' && call?.status === 'completed') {
    return call.outcome ? String(call.outcome) : 'Completed';
  }
  if (ms.milestoneKey === 'welcome_call' && call?.status === 'scheduled') {
    return 'Scheduled';
  }
  return null;
}

interface Props {
  journey: NonNullable<import('../types').Patient['journey']>;
}

export default function PatientJourney({ journey }: Props) {
  const [expanded, setExpanded] = useState(true);

  const { milestones, currentMilestoneKey } = journey;
  const sorted = [...milestones].sort((a, b) => a.sortOrder - b.sortOrder);

  const total          = sorted.length;
  const completedCount = sorted.filter(m => m.status === 'COMPLETED').length;
  const percentDone    = total > 0 ? Math.round((completedCount / total) * 100) : 0;

  const currentMs    = sorted.find(m => m.milestoneKey === currentMilestoneKey) ?? null;
  const currentLabel = currentMs?.title ?? sorted[0]?.title ?? '';
  const sub          = currentMs ? getMilestoneSubDetail(currentMs) : null;
  const allDone       = total > 0 && completedCount === total;

  const phaseGroups = PHASE_CONFIG.map(phase => ({
    ...phase,
    steps: sorted.filter(m => m.phase === phase.key),
  })).filter(g => g.steps.length > 0);

  function nodeState(ms: JourneyMilestone): 'done' | 'current' | 'locked' {
    if (ms.status === 'COMPLETED') return 'done';
    if (ms.milestoneKey === currentMilestoneKey) return 'current';
    if (ms.status === 'ACTION_REQUIRED' || ms.status === 'IN_PROGRESS') return 'current';
    return 'locked';
  }

  function phaseProgress(steps: JourneyMilestone[]): number {
    const done = steps.filter(m => m.status === 'COMPLETED').length;
    return steps.length > 0 ? (done / steps.length) * 100 : 0;
  }

  function statusBadge(state: 'done' | 'current' | 'locked') {
    if (state === 'done')    return <span className="pj-step-status pj-status-done">Done</span>;
    if (state === 'current') return <span className="pj-step-status pj-status-active">Active</span>;
    return <span className="pj-step-status pj-status-pending">Pending</span>;
  }

  return (
    <div className="pj-card">
      {/* ── Header ── */}
      <button className="pj-header" onClick={() => setExpanded(e => !e)} aria-expanded={expanded}>
        <div className="pj-header-left">
          <svg className="pj-icon" viewBox="0 0 40 40" aria-hidden>
            <path d="M2 20 H12 L16 8 L22 32 L27 20 H38" fill="none" stroke="currentColor"
              strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="pj-header-text">
            <span className="pj-title">Patient Journey</span>
            <span className="pj-subtitle">
              {currentLabel}
              {sub && <> · {sub}</>}
              <> · {completedCount} of {total} milestones complete</>
            </span>
          </div>
        </div>
        <div className="pj-header-right">
          <span className={`pj-status-chip${allDone ? ' pj-status-chip-done' : ''}`}>
            <span className="pj-status-dot" />
            {allDone ? 'Protocol Active' : currentLabel}
          </span>
          <svg className={`pj-chevron${expanded ? ' pj-chevron-open' : ''}`} width="14" height="14"
            viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <polyline points="4 6 8 10 12 6" />
          </svg>
        </div>
      </button>

      {/* ── Stepper ── */}
      {expanded && (
        <>
          <div className="pj-progress-row">
            <div className="pj-progress-track">
              <div className="pj-progress-fill" style={{ width: `${percentDone}%` }} />
            </div>
            <span className="pj-progress-label"><b>{percentDone}%</b> complete</span>
          </div>

          <div className="pj-body">
            <div className="pj-track">
              {phaseGroups.map((phase, phaseIdx) => {
                const isLastPhase = phaseIdx === phaseGroups.length - 1;
                const progress    = phaseProgress(phase.steps);

                return (
                  <div key={phase.key} className="pj-phase-group">
                    <div className="pj-phase">
                      <div className="pj-phase-label" style={{ color: phase.color }}>
                        {phase.label}
                      </div>
                      <div className="pj-phase-bar-track">
                        <div className="pj-phase-bar-fill" style={{ width: `${progress}%`, background: phase.color }} />
                      </div>

                      <div className="pj-steps">
                        {phase.steps.map((ms, i) => {
                          const state         = nodeState(ms);
                          const done          = state === 'done';
                          const current       = state === 'current';
                          const isLastInPhase = i === phase.steps.length - 1;
                          const segColor      = done ? phase.color : LOCKED_COLOR;

                          return (
                            <div key={ms.milestoneKey} className="pj-step">
                              <div className="pj-node-row">
                                <div
                                  className={`pj-node${done ? ' pj-done' : current ? ' pj-current' : ' pj-locked'}`}
                                  style={done || current ? { background: phase.color, boxShadow: `0 4px 10px -3px ${phase.color}88` } : undefined}
                                >
                                  {current && <span className="pj-pulse" style={{ borderColor: phase.color }} />}
                                  {done && (
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                                      <path d="M5 12l5 5L19 7" stroke="white" strokeWidth="2.6"
                                        strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                  )}
                                  {current && (
                                    <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden>
                                      <circle cx="5" cy="5" r="3" fill="white" />
                                    </svg>
                                  )}
                                </div>
                                {!isLastInPhase && (
                                  <div className="pj-seg" style={{ background: segColor }} />
                                )}
                              </div>
                              <span className={`pj-label${current ? ' pj-label-current' : done ? ' pj-label-done' : ''}`}
                                style={current ? { color: phase.color } : undefined}>
                                {ms.title}
                              </span>
                              {(() => {
                                const badge = statusBadge(state);
                                return state === 'done'
                                  ? <span className="pj-step-status" style={{ background: phase.soft, color: phase.color }}>Done</span>
                                  : badge;
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {!isLastPhase && <div className="pj-phase-connector" />}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
