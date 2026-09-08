import { useState } from 'react';
import { PhaseResponse } from '../types';
import './PhaseCriteriaCard.css';

interface Props {
  data: PhaseResponse;
  onBookAppointment?: () => void;
  onAddNote?: () => void;
  onOverride?: (newStatus: string, notes: string) => Promise<void>;
  onConfirmAdvance?: () => Promise<void>;
}

interface BarRowProps {
  label: string;
  sourceLabel: string;
  value: number | null;
  target: number | null;
  unit: string;
  higherIsBetter?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  estimated?: boolean;
}

function BarRow({
  label, sourceLabel, value, target, unit,
  higherIsBetter = true, disabled, disabledHint, estimated,
}: BarRowProps) {
  if (disabled) {
    return (
      <div className="pcc-bar-row pcc-bar-row--disabled">
        <div className="pcc-bar-meta">
          <span className="pcc-bar-label">{label}</span>
          <span className="pcc-bar-source">{sourceLabel}</span>
        </div>
        <div className="pcc-bar-track pcc-bar-track--disabled">
          <div className="pcc-bar-hint">{disabledHint}</div>
        </div>
      </div>
    );
  }

  const pct = (value !== null && target !== null && target > 0)
    ? Math.min(100, (higherIsBetter
        ? (value / target) * 100
        : Math.max(0, (1 - (value / target)) * 100 + (value <= target ? 100 : 0))
      ))
    : 0;
  const met = value !== null && target !== null && (higherIsBetter ? value >= target : value <= target);

  return (
    <div className="pcc-bar-row">
      <div className="pcc-bar-meta">
        <span className="pcc-bar-label">{label}</span>
        <span className="pcc-bar-source">{sourceLabel}{estimated && <em className="pcc-est">*est</em>}</span>
        <span className={`pcc-bar-value ${met ? 'pcc-bar-value--met' : ''}`}>
          {value !== null ? `${value} ${unit}` : '—'}
          {target !== null && <span className="pcc-bar-target"> / {target} {unit}</span>}
        </span>
      </div>
      <div className="pcc-bar-track">
        <div
          className={`pcc-bar-fill ${met ? 'pcc-bar-fill--met' : 'pcc-bar-fill--progress'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function BoolRow({ label, met }: { label: string; met: boolean }) {
  return (
    <div className="pcc-bool-row">
      <span className={`pcc-bool-icon ${met ? 'pcc-bool-icon--met' : 'pcc-bool-icon--pending'}`}>
        {met ? (
          <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden>
            <polyline points="2,7 5.5,10.5 12,3.5"
              stroke="currentColor" strokeWidth="2.2"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden>
            <circle cx="5" cy="5" r="4" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        )}
      </span>
      <span className="pcc-bool-label">{label}</span>
    </div>
  );
}

function OverrideModal({ onClose, onSubmit }: {
  onClose: () => void;
  onSubmit: (notes: string) => Promise<void>;
}) {
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit() {
    if (notes.trim().length < 10) return;
    setSaving(true);
    await onSubmit(notes);
    setSaving(false);
    onClose();
  }

  return (
    <div className="pcc-modal-overlay" onClick={onClose}>
      <div className="pcc-modal" onClick={e => e.stopPropagation()}>
        <h3 className="pcc-modal-title">Override Phase Status</h3>
        <p className="pcc-modal-body">
          Document your clinical reasoning for returning this patient to On Track status.
          This is recorded in the phase audit log.
        </p>
        <textarea
          className="pcc-modal-textarea"
          placeholder="Enter clinical reasoning (min 10 characters)…"
          value={notes}
          onChange={e => setNotes(e.target.value)}
          rows={4}
        />
        <div className="pcc-modal-actions">
          <button className="pcc-modal-cancel" onClick={onClose}>Cancel</button>
          <button
            className="pcc-modal-confirm"
            onClick={handleSubmit}
            disabled={notes.trim().length < 10 || saving}
          >
            {saving ? 'Saving…' : 'Confirm Override'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PhaseCriteriaCard({ data, onBookAppointment, onAddNote, onOverride, onConfirmAdvance }: Props) {
  const [expanded, setExpanded] = useState(true);
  const [showOverride, setShowOverride] = useState(false);
  const [advancing, setAdvancing] = useState(false);

  const {
    currentPhase, phaseStatus, dataTier, cgmDaysAvailable,
    personalizedTargets, scoreBreakdown, daysRemaining,
  } = data;

  const targets = personalizedTargets || {};
  const cgmReady = dataTier === 'EVALUABLE' || dataTier === 'RICHLY_MONITORED';
  const phase2plus = currentPhase >= 2;
  const phase3plus = currentPhase >= 3;

  // derive values from scoreBreakdown where possible
  const hba1cSource = (scoreBreakdown as Record<string, unknown>)?.hba1c_source as string | undefined;
  const isEstimated = hba1cSource === 'cgm_derived_gmi';

  return (
    <div className="pcc-card">
      {/* Header */}
      <button className="pcc-header" onClick={() => setExpanded(e => !e)} aria-expanded={expanded}>
        <div className="pcc-header-left">
          <svg className="pcc-icon" width="13" height="13" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
          <span className="pcc-title">Phase {currentPhase} Unlock Criteria</span>
        </div>
        <svg className={`pcc-chevron${expanded ? ' pcc-chevron-open' : ''}`} width="14" height="14"
          viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <polyline points="4 6 8 10 12 6" />
        </svg>
      </button>

      {expanded && (
        <div className="pcc-body">
          {/* Status Banner */}
          {phaseStatus === 'AWAITING_DATA' && (
            <div className="pcc-banner pcc-banner--info">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              Patient is in CGM warm-up (Day {Math.min(cgmDaysAvailable, 14)} of 14).
              Phase evaluation begins once a full 14-day window is available.
            </div>
          )}

          {phaseStatus === 'LAGGING' && (
            <div className="pcc-banner pcc-banner--warning">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              {daysRemaining !== null ? `${daysRemaining} days remaining in Phase ${currentPhase}.` : ''}
              {' '}Review progress with patient.
            </div>
          )}

          {phaseStatus === 'STALLED' && (
            <div className="pcc-banner pcc-banner--critical">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              Phase {currentPhase} deadline passed. Clinical intervention required.
              <div className="pcc-cta-row">
                {onBookAppointment && (
                  <button className="pcc-cta pcc-cta--primary" onClick={onBookAppointment}>
                    Book Appointment
                  </button>
                )}
                {onAddNote && (
                  <button className="pcc-cta pcc-cta--secondary" onClick={onAddNote}>
                    Add Clinical Note
                  </button>
                )}
                {onOverride && (
                  <button className="pcc-cta pcc-cta--ghost" onClick={() => setShowOverride(true)}>
                    Override Phase Status
                  </button>
                )}
              </div>
            </div>
          )}

          {phaseStatus === 'FAST_TRACK' && (
            <div className="pcc-banner pcc-banner--success">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" />
              </svg>
              Exceptional progress! Phase {currentPhase} target met ahead of schedule.
            </div>
          )}

          {phaseStatus === 'CRITERIA_MET' && (
            <div className="pcc-banner pcc-banner--ready">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
              All Phase {currentPhase} criteria met. Ready to advance to Phase {currentPhase + 1}.
              {onConfirmAdvance && (
                <div className="pcc-cta-row">
                  <button
                    className="pcc-cta pcc-cta--advance"
                    disabled={advancing}
                    onClick={async () => {
                      setAdvancing(true);
                      await onConfirmAdvance();
                      setAdvancing(false);
                    }}
                  >
                    {advancing ? 'Advancing…' : `Confirm Advance to Phase ${currentPhase + 1}`}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Criteria bars */}
          {phase2plus && (
            <div className="pcc-criteria">
              <BarRow
                label="HbA1c Drop"
                sourceLabel={isEstimated ? 'Estimated (GMI)' : 'Lab Report'}
                value={targets.phase2_hba1c_drop_target ? (data.lastLabHba1c ? +((+(targets.baseline_hba1c ?? 0) - data.lastLabHba1c).toFixed(2)) : null) : null}
                target={targets.phase2_hba1c_drop_target ?? 1.0}
                unit="%"
                higherIsBetter
                estimated={isEstimated}
              />
              <BarRow
                label="Weight Loss"
                sourceLabel="Body Metrics"
                value={targets.baseline_weight_kg && data.latestWeightKg != null
                  ? +((+(targets.baseline_weight_kg ?? 0) - data.latestWeightKg).toFixed(2))
                  : null}
                target={targets.baseline_weight_kg && targets.phase2_weight_target_kg
                  ? +((+(targets.baseline_weight_kg ?? 0) - +(targets.phase2_weight_target_kg ?? 0)).toFixed(2))
                  : null}
                unit="kg"
                higherIsBetter
              />
              <BarRow
                label="Visceral Fat Area (VFA)"
                sourceLabel="Anthropometrics"
                value={data.latestVfaCm2 ?? null}
                target={targets.healthy_vfa_threshold_cm2 ?? null}
                unit="cm²"
                higherIsBetter={false}
              />
              <BarRow
                label="Time In Range (TIR)"
                sourceLabel="CGM (last 14d)"
                value={cgmReady ? (scoreBreakdown?.tir_pts ? +(scoreBreakdown.tir_pts / 5) * (targets.target_tir_pct ?? 75) : null) : null}
                target={targets.target_tir_pct ?? 75}
                unit="%"
                higherIsBetter
                disabled={!cgmReady}
                disabledHint={`Waiting for 14 days of CGM data (Day ${Math.min(cgmDaysAvailable, 14)}/14)`}
              />
              {phase3plus && (
                <BoolRow
                  label="Medications Tapered"
                  met={targets.medications_tapered === 1 || !!(targets as Record<string, unknown>).medications_tapered}
                />
              )}
            </div>
          )}

          {!phase2plus && (
            <div className="pcc-phase1-msg">
              Baseline period — clinical criteria evaluation begins in Phase 2 after the doctor confirms
              the baseline values.
            </div>
          )}
        </div>
      )}

      {showOverride && onOverride && (
        <OverrideModal
          onClose={() => setShowOverride(false)}
          onSubmit={async (notes) => {
            await onOverride('ON_TRACK', notes);
          }}
        />
      )}
    </div>
  );
}
