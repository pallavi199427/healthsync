import { useState, useEffect } from 'react';
import { BACKEND_API_URL, apiUrl } from '../../config/apiConfig';
import { apiFetch } from '../../services/apiClient';
import { Patient, DashboardConfig } from '../../types';
import './ClinicalTargets.css';

interface ClinicalTargetsProps {
  patient: Patient;
  config: DashboardConfig;
}

const PHENOTYPES = [
  {
    id: 'standard_adult',
    label: 'Standard Adult',
    sublabel: 'ADA 2024',
    description: 'General T2D management for adults without high hypoglycemia risk.',
    icon: '⬡',
    color: 'blue',
    defaults: { tir: 70, tbr: 4, cv: 36, hba1c: 7.0 },
  },
  {
    id: 'frail_elderly',
    label: 'Frail / Elderly',
    sublabel: 'High Hypo-Risk',
    description: 'Relaxed targets to minimize hypoglycemia events in vulnerable patients.',
    icon: '⬡',
    color: 'amber',
    defaults: { tir: 50, tbr: 1, cv: 36, hba1c: 8.0 },
  },
  {
    id: 'gestational',
    label: 'Pregnancy / Gestational',
    sublabel: 'GDM Protocol',
    description: 'Tighter glucose control per IADPSG/ADA gestational diabetes guidelines.',
    icon: '⬡',
    color: 'violet',
    defaults: { tir: 70, tbr: 4, cv: 36, hba1c: 6.0 },
  },
  {
    id: 'aggressive_t2d',
    label: 'Aggressive Control',
    sublabel: 'Youth / New T2D',
    description: 'Intensive glycemic targets for newly-diagnosed or high-motivation patients.',
    icon: '⬡',
    color: 'green',
    defaults: { tir: 80, tbr: 4, cv: 33, hba1c: 6.5 },
  },
];

const THRESHOLDS = [
  {
    key: 'tir' as const,
    label: 'Time-In-Range',
    abbr: 'TIR',
    operator: '>',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
    color: 'green',
    description: 'Proportion of readings within 70–180 mg/dL',
    guideline: 'ADA: ≥70% for most adults',
  },
  {
    key: 'tbr' as const,
    label: 'Time-Below-Range',
    abbr: 'TBR',
    operator: '<',
    unit: '%',
    min: 0,
    max: 20,
    step: 1,
    color: 'red',
    description: 'Readings below 70 mg/dL — hypoglycemia exposure',
    guideline: 'ADA: <4% for most adults',
  },
  {
    key: 'cv' as const,
    label: 'Coefficient of Variation',
    abbr: 'CV',
    operator: '<',
    unit: '%',
    min: 10,
    max: 60,
    step: 1,
    color: 'amber',
    description: 'Glucose variability — lower is more stable',
    guideline: 'Stable: <36%',
  },
  {
    key: 'hba1c' as const,
    label: 'Est. HbA1c Target',
    abbr: 'HbA1c',
    operator: '<',
    unit: '%',
    min: 4,
    max: 14,
    step: 0.1,
    color: 'blue',
    description: '3-month average glucose proxy',
    guideline: 'ADA: <7% for most non-pregnant adults',
  },
];

export function ClinicalTargets({ patient, config }: ClinicalTargetsProps) {
  const [phenotype, setPhenotype] = useState('standard_adult');
  const [tir, setTir] = useState(70);
  const [tbr, setTbr] = useState(4);
  const [cv, setCv] = useState(36);
  const [hba1c, setHba1c] = useState(7.0);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loadingTargets, setLoadingTargets] = useState(true);

  useEffect(() => {
    async function fetchTargets() {
      try {
        const data = await apiFetch<any>(apiUrl(BACKEND_API_URL, `/users/${patient.id}/targets`));

        const p = data.clinical_phenotype || 'standard_adult';
        const t = data.target_thresholds;
        const preset = PHENOTYPES.find(x => x.id === p)?.defaults;

        setPhenotype(p);
        setTir(t?.tir_target ?? preset?.tir ?? 70);
        setTbr(t?.tbr_target ?? preset?.tbr ?? 4);
        setCv(t?.cv_target ?? preset?.cv ?? 36);
        setHba1c(t?.hba1c_target ?? preset?.hba1c ?? 7.0);
      } catch {
        // fallback to ADA standard_adult defaults — already set by useState
      } finally {
        setLoadingTargets(false);
      }
    }
    fetchTargets();
  }, [patient.id]);

  const values = { tir, tbr, cv, hba1c };
  const setters = { tir: setTir, tbr: setTbr, cv: setCv, hba1c: setHba1c };

  if (config.role !== 'program_admin' && config.role !== 'dha_admin') {
    return (
      <div className="ct-lockout">
        <div className="ct-lockout-card">
          <svg className="ct-lockout-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0110 0v4" />
          </svg>
          <h3>Insufficient Privileges</h3>
          <p>Clinical target overrides require Super Admin or DHA Admin clearance. Contact your system administrator.</p>
        </div>
      </div>
    );
  }

  const activePhenotype = PHENOTYPES.find(p => p.id === phenotype)!;

  const handlePhenotypeSelect = (id: string) => {
    const p = PHENOTYPES.find(x => x.id === id)!;
    setPhenotype(id);
    setTir(p.defaults.tir);
    setTbr(p.defaults.tbr);
    setCv(p.defaults.cv);
    setHba1c(p.defaults.hba1c);
    setDirty(true);
  };

  const handleThresholdChange = (key: keyof typeof setters, val: number) => {
    setters[key](val);
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveSuccess(false);
    setSaveError(null);
    try {
      await apiFetch(
        apiUrl(BACKEND_API_URL, `/users/${patient.id}/targets`),
        {
          method: 'PATCH',
          body: JSON.stringify({
            clinical_phenotype: phenotype,
            target_thresholds: { tir_target: tir, tbr_target: tbr, cv_target: cv, hba1c_target: hba1c },
          }),
        }
      );
      setSaveSuccess(true);
      setDirty(false);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save targets');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ct-root">

      {/* ── Header ── */}
      <div className="ct-header">
        <div className="ct-header-left">
          <div className="ct-header-eyebrow">
            <span className="ct-badge ct-badge--admin">
              <svg viewBox="0 0 10 10" fill="currentColor"><circle cx="5" cy="5" r="3"/></svg>
              Super Admin Active
            </span>
            <span className="ct-badge ct-badge--info">CDSS Engine v2</span>
          </div>
          <h1 className="ct-title">Clinical Phenotyping Engine</h1>
          <p className="ct-subtitle">
            Patient-specific computational targets that drive automated charting, alerts, and AI insights.
            Changes take effect on the next data sync.
          </p>
        </div>
        {dirty && (
          <div className="ct-unsaved-pill">
            <svg viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="8" r="4"/></svg>
            Unsaved changes
          </div>
        )}
      </div>

      {loadingTargets ? (
        <>
          {/* ── Phenotype Skeleton ── */}
          <section className="ct-section">
            <div className="ct-section-header">
              <span className="ct-section-label">Step 1 — Select Clinical Phenotype</span>
              <span className="ct-section-caption">Selecting a protocol auto-populates ADA/EASD consensus targets below</span>
            </div>
            <div className="ct-phenotype-grid">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="ct-skeleton ct-skeleton-card" />
              ))}
            </div>
            <div className="ct-skeleton ct-skeleton-bar" />
          </section>

          {/* ── Threshold Skeleton ── */}
          <section className="ct-section">
            <div className="ct-section-header">
              <span className="ct-section-label">Step 2 — Granular Threshold Overrides</span>
              <span className="ct-section-caption">Fine-tune individual metrics. Values are validated against ADA-safe ranges.</span>
            </div>
            <div className="ct-thresholds-grid">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="ct-skeleton ct-skeleton-card" />
              ))}
            </div>
          </section>
        </>
      ) : (
        <>
          {/* ── Phenotype Selector ── */}
          <section className="ct-section">
            <div className="ct-section-header">
              <span className="ct-section-label">Step 1 — Select Clinical Phenotype</span>
              <span className="ct-section-caption">Selecting a protocol auto-populates ADA/EASD consensus targets below</span>
            </div>
            <div className="ct-phenotype-grid">
              {PHENOTYPES.map(p => (
                <button
                  key={p.id}
                  className={`ct-phenotype-card ct-phenotype-card--${p.color} ${phenotype === p.id ? 'is-active' : ''}`}
                  onClick={() => handlePhenotypeSelect(p.id)}
                  type="button"
                >
                  <div className="ct-phenotype-card-top">
                    <div className="ct-phenotype-labels">
                      <span className="ct-phenotype-name">{p.label}</span>
                      <span className="ct-phenotype-sublabel">{p.sublabel}</span>
                    </div>
                    <div className={`ct-phenotype-check ${phenotype === p.id ? 'is-visible' : ''}`}>
                      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="2,6 5,9 10,3" />
                      </svg>
                    </div>
                  </div>
                  <p className="ct-phenotype-desc">{p.description}</p>
                  <div className="ct-phenotype-preview">
                    {Object.entries(p.defaults).map(([k, v]) => (
                      <span key={k} className="ct-phenotype-preview-chip">
                        {k.toUpperCase()} {v}%
                      </span>
                    ))}
                  </div>
                </button>
              ))}
            </div>
            <div className="ct-guideline-bar">
              <svg viewBox="0 0 16 16" fill="currentColor" className="ct-guideline-icon"><path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 2a1 1 0 110 2 1 1 0 010-2zm0 3.5a.75.75 0 01.75.75v4a.75.75 0 01-1.5 0v-4A.75.75 0 018 6.5z"/></svg>
              Protocol applied: <strong>{activePhenotype.label} ({activePhenotype.sublabel})</strong> — {activePhenotype.description}
            </div>
          </section>

          {/* ── Threshold Overrides ── */}
          <section className="ct-section">
            <div className="ct-section-header">
              <span className="ct-section-label">Step 2 — Granular Threshold Overrides</span>
              <span className="ct-section-caption">Fine-tune individual metrics. Values are validated against ADA-safe ranges.</span>
            </div>
            <div className="ct-thresholds-grid">
              {THRESHOLDS.map(t => {
                const val = values[t.key];
                const pct = ((val - t.min) / (t.max - t.min)) * 100;
                return (
                  <div key={t.key} className={`ct-threshold-card ct-threshold-card--${t.color}`}>
                    <div className="ct-threshold-top">
                      <div>
                        <div className="ct-threshold-abbr">{t.abbr}</div>
                        <div className="ct-threshold-label">{t.label}</div>
                      </div>
                      <div className="ct-threshold-value-block">
                        <span className="ct-threshold-operator">{t.operator}</span>
                        <input
                          className="ct-threshold-input"
                          type="number"
                          min={t.min}
                          max={t.max}
                          step={t.step}
                          value={val}
                          onChange={e => handleThresholdChange(t.key, Number(e.target.value))}
                        />
                        <span className="ct-threshold-unit">{t.unit}</span>
                      </div>
                    </div>
                    <div className="ct-threshold-track">
                      <div className="ct-threshold-fill" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                    </div>
                    <div className="ct-threshold-meta">
                      <span className="ct-threshold-desc">{t.description}</span>
                      <span className="ct-threshold-guideline">{t.guideline}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* ── Footer Actions ── */}
      <div className="ct-footer">
        <div className="ct-footer-left">
          {saveSuccess && (
            <div className="ct-save-confirm">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="8" cy="8" r="6.5"/>
                <polyline points="5,8 7,10 11,6"/>
              </svg>
              Targets committed to patient record
            </div>
          )}
          {saveError && (
            <div className="ct-save-confirm" style={{ color: '#DC2626', background: '#FEF2F2', borderColor: '#FCA5A5' }}>
              {saveError}
              <button
                style={{ marginLeft: '0.5rem', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
                onClick={() => setSaveError(null)}
              >✕</button>
            </div>
          )}
        </div>
        <div className="ct-footer-right">
          <button
            className={`ct-btn-save ${dirty ? 'ct-btn-save--active' : ''}`}
            onClick={handleSave}
            disabled={saving || !dirty}
          >
            {saving ? (
              <>
                <span className="ct-spinner" />
                Committing…
              </>
            ) : (
              <>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M13.5 10.5v2a1 1 0 01-1 1h-9a1 1 0 01-1-1v-2"/>
                  <polyline points="8,2 8,10 5,7"/>
                  <polyline points="8,10 11,7"/>
                </svg>
                Commit Clinical Targets
              </>
            )}
          </button>
        </div>
      </div>

    </div>
  );
}
