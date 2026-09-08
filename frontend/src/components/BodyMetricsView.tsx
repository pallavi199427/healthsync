import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  BriefcaseBusiness,
  CircleAlert,
  DraftingCompass,
  HeartPulse,
  Microscope,
  Moon,
  Pencil,
  Plus,
  Ruler,
  Salad,
  Scale,
  Sun,
  Timer,
} from 'lucide-react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch, ApiCallError } from '../services/apiClient';
import { logger } from '../utils/logger';
import './BodyMetricsView.css';

interface BodyMetricsViewProps {
  userId: string | number;
  currentUserName: string;
  patientAge?: number;
  onBack: () => void;
}



interface LifestyleInfo {
  id?: number;
  user_id?: number;
  wake_time: string;
  sleep_time: string;
  work_start_time: string;
  work_end_time: string;
  diet_preferences: string[];
  allergies_intolerances: string;
  activity_level: string;
}

const BodyMetricsView: React.FC<BodyMetricsViewProps> = ({ userId, currentUserName, patientAge, onBack }) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Lifestyle info state
  const [showLifestyleForm, setShowLifestyleForm] = useState(false);
  const [lifestyleInfo, setLifestyleInfo] = useState<LifestyleInfo | null>(null);
  const [lifestyleLoading, setLifestyleLoading] = useState(false);
  const [lifestyleFormData, setLifestyleFormData] = useState<LifestyleInfo>({
    wake_time: '',
    sleep_time: '',
    work_start_time: '',
    work_end_time: '',
    diet_preferences: [],
    allergies_intolerances: '',
    activity_level: ''
  });

  const [formData, setFormData] = useState({
    measured_date: new Date().toISOString().split('T')[0],
    weight: '',
    height: '',
    neck_circumference: '',
    waist_circumference: '',
    hip_circumference: '',
    gender: 'male',
    age: patientAge?.toString() || '',
    notes: '',
  });

  useEffect(() => {
    fetchLifestyleInfo();
  }, [userId]);

  const fetchLifestyleInfo = async () => {
    try {
      const data = await apiFetch<LifestyleInfo>(apiUrl(API_CONFIG.BACKEND_API_URL, `/lifestyle-info/${userId}`));
      setLifestyleInfo(data);
      setLifestyleFormData({
        wake_time: data.wake_time || '',
        sleep_time: data.sleep_time || '',
        work_start_time: data.work_start_time || '',
        work_end_time: data.work_end_time || '',
        diet_preferences: data.diet_preferences || [],
        allergies_intolerances: data.allergies_intolerances || '',
        activity_level: data.activity_level || ''
      });
    } catch (err: any) {
      if (err instanceof ApiCallError && err.statusCode === 404) {
        setLifestyleInfo(null);
        return;
      }
      logger.error('Failed to fetch lifestyle info:', err);
    }
  };

  const handleLifestyleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLifestyleLoading(true);
    setError(null);

    try {
      await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/lifestyle-info/${userId}`), {
        method: 'POST',
        body: JSON.stringify({
          ...lifestyleFormData,
          recorded_by: currentUserName
        }),
      });

      await fetchLifestyleInfo();
      setShowLifestyleForm(false);
    } catch (err: any) {
      setError(err.message || 'An error occurred while saving lifestyle information');
    } finally {
      setLifestyleLoading(false);
    }
  };

  const handleLifestyleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;

    if (type === 'checkbox') {
      const checkbox = e.target as HTMLInputElement;
      const checkboxValue = checkbox.value;

      setLifestyleFormData(prev => {
        const currentPrefs = prev.diet_preferences || [];
        if (checkbox.checked) {
          return { ...prev, diet_preferences: [...currentPrefs, checkboxValue] };
        } else {
          return { ...prev, diet_preferences: currentPrefs.filter(p => p !== checkboxValue) };
        }
      });
    } else {
      setLifestyleFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const body: any = {
        gender: formData.gender,
        notes: formData.notes || null,
        measured_date: formData.measured_date,
        recorded_by: currentUserName,
      };

      if (formData.weight)             body.weight              = parseFloat(formData.weight);
      if (formData.height)             body.height              = parseFloat(formData.height);
      if (formData.neck_circumference) body.neck_circumference  = parseFloat(formData.neck_circumference);
      if (formData.waist_circumference)body.waist_circumference = parseFloat(formData.waist_circumference);
      if (formData.hip_circumference)  body.hip_circumference   = parseFloat(formData.hip_circumference);
      if (formData.age)                body.age                 = parseInt(formData.age);

      await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/body-metrics/${userId}`), {
        method: 'POST',
        body: JSON.stringify(body),
      });

      handleCancelForm();
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelForm = () => {
    setShowForm(false);
    
    setFormData({
      measured_date: new Date().toISOString().split('T')[0],
      weight: '',
      height: '',
      neck_circumference: '',
      waist_circumference: '',
      hip_circumference: '',
      gender: 'male',
      age: patientAge?.toString() || '',
      notes: '',
    });
  };



  return (
    <div className="bm-page">

      {/* ── Page Hero ── */}
      <div className="bm-hero">
        <button className="bm-back-btn" onClick={onBack}>
          <ArrowLeft size={16} strokeWidth={2.4} />
          Back to Patient Details
        </button>
        <div className="bm-hero-title">
          <h1>Body Metrics</h1>
          <p>Record and manage anthropometric measurements</p>
        </div>
      </div>

      {error && <div className="bm-error">{error}</div>}

      {/* ── Two Feature Cards ── */}
      <div className="bm-cards-row">

        {/* Lifestyle Card */}
        <div className="bm-card bm-card--lif">
          <div className="bm-card-top">
            <div className="bm-card-icon-wrap bm-icon-lif"><Moon size={24} strokeWidth={2.2} /></div>
            <div>
              <h3 className="bm-card-title">Lifestyle Profile</h3>
              <p className="bm-card-sub">Used to personalise patient protocol</p>
            </div>
          </div>

          {lifestyleInfo ? (
            <div className="bm-lif-summary">
              {lifestyleInfo.wake_time && (
                <div className="bm-lif-row">
                  <span className="bm-lif-key"><Sun size={14} /> Wake / Sleep</span>
                  <span className="bm-lif-val">{lifestyleInfo.wake_time} – {lifestyleInfo.sleep_time || '—'}</span>
                </div>
              )}
              {lifestyleInfo.work_start_time && (
                <div className="bm-lif-row">
                  <span className="bm-lif-key"><BriefcaseBusiness size={14} /> Work hours</span>
                  <span className="bm-lif-val">{lifestyleInfo.work_start_time} – {lifestyleInfo.work_end_time || '—'}</span>
                </div>
              )}
              {lifestyleInfo.diet_preferences?.length > 0 && (
                <div className="bm-lif-row">
                  <span className="bm-lif-key"><Salad size={14} /> Diet</span>
                  <span className="bm-lif-val">{lifestyleInfo.diet_preferences.map(d => d.replace('_', '-')).join(', ')}</span>
                </div>
              )}
              {lifestyleInfo.activity_level && (
                <div className="bm-lif-row">
                  <span className="bm-lif-key"><Timer size={14} /> Activity</span>
                  <span className="bm-lif-val bm-lif-val--capitalize">{lifestyleInfo.activity_level}</span>
                </div>
              )}
              {lifestyleInfo.allergies_intolerances && (
                <div className="bm-lif-row">
                  <span className="bm-lif-key"><CircleAlert size={14} /> Allergies</span>
                  <span className="bm-lif-val">{lifestyleInfo.allergies_intolerances}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="bm-card-empty">No lifestyle data recorded yet. Add it to personalise the patient's diet &amp; exercise protocol.</p>
          )}

          <button className="bm-cta bm-cta--sec" onClick={() => setShowLifestyleForm(true)}>
            {lifestyleInfo ? <Pencil size={16} /> : <Plus size={16} />}
            {lifestyleInfo ? 'Edit Lifestyle Info' : 'Add Lifestyle Info'}
          </button>
        </div>

        {/* Measurement Card */}
        <div className="bm-card bm-card--measure">
          <div className="bm-card-top">
            <div className="bm-card-icon-wrap bm-icon-measure"><Ruler size={24} strokeWidth={2.2} /></div>
            <div>
              <h3 className="bm-card-title">Add Measurement</h3>
              <p className="bm-card-sub">Record today's body composition</p>
            </div>
          </div>

          <p className="bm-card-empty">Enter weight, height, and circumferences. The system will automatically calculate BMI, body fat %, and visceral fat area.</p>

          <div className="bm-metric-tags">
            {['BMI', 'Body Fat %', 'Visceral Fat (VFA)', 'Neck · Waist · Hip'].map(t => (
              <span key={t} className="bm-metric-tag">{t}</span>
            ))}
          </div>

          <button className="bm-cta bm-cta--pri" onClick={() => setShowForm(true)}>
            <Plus size={16} />
            Add Measurement
          </button>
        </div>

      </div>

      {/* ── Reference Strip ── */}
      <div className="bm-ref-strip">
        {[
          { icon: Scale, label: 'BMI', ranges: [{ c: 'low', t: '<18.5 Underweight' }, { c: 'ok', t: '18.5-25 Normal' }, { c: 'warn', t: '25-30 Overweight' }, { c: 'bad', t: '>=30 Obese' }] },
          { icon: Microscope, label: 'Body Fat %', ranges: [{ c: 'info', t: 'US Navy Method' }, { c: 'info', t: 'Neck + Waist' }, { c: 'info', t: '+ Hip for female' }] },
          { icon: HeartPulse, label: 'VFA (cm²)', ranges: [{ c: 'ok', t: '<100 Low Risk' }, { c: 'warn', t: '100-150 Moderate' }, { c: 'bad', t: '>=150 High Risk' }] },
          { icon: DraftingCompass, label: 'Circumferences', ranges: [{ c: 'info', t: 'Neck' }, { c: 'info', t: 'Waist' }, { c: 'info', t: 'Hip' }] },
        ].map(r => (
          <div key={r.label} className="bm-ref-card">
            <div className="bm-ref-header">
              <span className="bm-ref-icon"><r.icon size={18} strokeWidth={2.1} /></span>
              <span className="bm-ref-label">{r.label}</span>
            </div>
            <div className="bm-ref-ranges">
              {r.ranges.map(rv => (
                <span key={rv.t} className={`bm-range bm-range--${rv.c}`}>{rv.t}</span>
              ))}
            </div>
          </div>
        ))}
      </div>



      {showForm && (
        <div className="metric-form-overlay" onClick={(e) => { if (e.target === e.currentTarget) handleCancelForm(); }}>
          <div className="bmf-modal">

            {/* ── Modal Header ── */}
            <div className="bmf-header">
              <div className="bmf-header-left">
                <span className="bmf-header-icon">📏</span>
                <div>
                  <h3 className="bmf-title">Add Body Measurement</h3>
                </div>
              </div>
              <button className="bmf-close" onClick={handleCancelForm} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="bmf-body">

              {/* Row 1: Date + Gender */}
              <div className="bmf-row-2">
                <div className="bmf-field">
                  <label className="bmf-label">Measurement Date *</label>
                  <input
                    type="date"
                    className="bmf-input"
                    name="measured_date"
                    value={formData.measured_date}
                    onChange={handleChange}
                    required
                    disabled={saving}
                  />
                </div>

                <div className="bmf-field">
                  <label className="bmf-label">Biological Sex *</label>
                  <div className="bmf-toggle">
                    {['male', 'female'].map(g => (
                      <button
                        key={g}
                        type="button"
                        className={`bmf-toggle-btn${formData.gender === g ? ' bmf-toggle-btn--active' : ''}`}
                        onClick={() => setFormData(p => ({ ...p, gender: g }))}
                        disabled={saving}
                      >
                        {g === 'male' ? '♂ Male' : '♀ Female'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Row 2: Weight + Height */}
              <div className="bmf-row-2">
                <div className="bmf-field">
                  <label className="bmf-label">Weight <span className="bmf-unit">kg</span></label>
                  <input type="number" step="0.1" className="bmf-input" name="weight"
                    value={formData.weight} onChange={handleChange} placeholder="e.g. 70.5" disabled={saving} />
                </div>
                <div className="bmf-field">
                  <label className="bmf-label">Height <span className="bmf-unit">cm</span></label>
                  <input type="number" step="0.1" className="bmf-input" name="height"
                    value={formData.height} onChange={handleChange} placeholder="e.g. 175" disabled={saving} />
                </div>
              </div>

              {/* Circumferences divider */}
              <div className="bmf-section-divider">
                <span>Circumferences <span className="bmf-section-hint">used for body fat % calculation</span></span>
              </div>

              {/* Row 3: Neck + Waist + Hip */}
              <div className="bmf-row-3">
                <div className="bmf-field">
                  <label className="bmf-label">Neck <span className="bmf-unit">cm</span></label>
                  <input type="number" step="0.1" className="bmf-input" name="neck_circumference"
                    value={formData.neck_circumference} onChange={handleChange} placeholder="e.g. 38" disabled={saving} />
                </div>
                <div className="bmf-field">
                  <label className="bmf-label">Waist <span className="bmf-unit">cm</span></label>
                  <input type="number" step="0.1" className="bmf-input" name="waist_circumference"
                    value={formData.waist_circumference} onChange={handleChange} placeholder="e.g. 85" disabled={saving} />
                </div>
                <div className="bmf-field">
                  <label className="bmf-label">
                    Hip <span className="bmf-unit">cm</span>
                    {formData.gender === 'female' && <span className="bmf-required-tag">required ♀</span>}
                  </label>
                  <input type="number" step="0.1" className="bmf-input" name="hip_circumference"
                    value={formData.hip_circumference} onChange={handleChange} placeholder="e.g. 95" disabled={saving} />
                </div>
              </div>

              {/* Notes */}
              <div className="bmf-field">
                <label className="bmf-label">Notes <span className="bmf-optional">optional</span></label>
                <textarea className="bmf-input bmf-textarea" name="notes" rows={2}
                  value={formData.notes} onChange={handleChange}
                  placeholder="e.g. Post-meal measurement, patient fully clothed"
                  disabled={saving} />
              </div>

              {/* Footer bar */}
              <div className="bmf-footer">
                <div className="bmf-footer-meta">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                  </svg>
                  Age&nbsp;
                  <input
                    type="number" className="bmf-age-inline" name="age"
                    value={formData.age} onChange={handleChange}
                    min="1" max="150" disabled={saving}
                    title="Age used for VFA calculation"
                  />
                  &nbsp;yrs · used for VFA
                </div>
                <div className="bmf-footer-actions">
                  <button type="button" className="bmf-btn-cancel" onClick={handleCancelForm} disabled={saving}>
                    Cancel
                  </button>
                  <button type="submit" className="bmf-btn-save" disabled={saving}>
                    {saving ? 'Saving…' : 'Save →'}
                  </button>
                </div>
              </div>

            </form>
          </div>
        </div>
      )}


      {showLifestyleForm && (
        <div className="metric-form-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowLifestyleForm(false); }}>
          <div className="bmf-modal lif-modal">

            {/* Header */}
            <div className="bmf-header">
              <div className="bmf-header-left">
                <span className="bmf-header-icon">🌙</span>
                <div>
                  <h3 className="bmf-title">{lifestyleInfo ? 'Edit' : 'Add'} Lifestyle Information</h3>
                  <p className="bmf-subtitle">Personalises the patient's diet &amp; exercise protocol</p>
                </div>
              </div>
              <button className="bmf-close" onClick={() => setShowLifestyleForm(false)} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>

            <form onSubmit={handleLifestyleSubmit} className="bmf-body">

              {/* ── Daily Schedule ── */}
              <div className="bmf-section-divider"><span>Daily Schedule</span></div>

              <div className="lif-time-grid">
                {[
                  { id: 'wake_time',        label: 'Wake Up',    icon: '☀️' },
                  { id: 'sleep_time',       label: 'Sleep',      icon: '🌙' },
                  { id: 'work_start_time',  label: 'Work Start', icon: '💼' },
                  { id: 'work_end_time',    label: 'Work End',   icon: '🏠' },
                ].map(f => (
                  <div key={f.id} className="bmf-field">
                    <label className="bmf-label">
                      <span className="lif-time-icon">{f.icon}</span> {f.label}
                    </label>
                    <input
                      type="time"
                      className="bmf-input lif-time-input"
                      name={f.id}
                      value={(lifestyleFormData as any)[f.id]}
                      onChange={handleLifestyleChange}
                      disabled={lifestyleLoading}
                    />
                  </div>
                ))}
              </div>

              {/* ── Diet Preferences ── */}
              <div className="bmf-section-divider"><span>Diet Preference <span className="bmf-section-hint">select all that apply</span></span></div>

              <div className="lif-diet-row">
                {[
                  { value: 'vegetarian',    label: 'Vegetarian',   icon: '🥗' },
                  { value: 'non_vegetarian',label: 'Non-Veg',      icon: '🍖' },
                  { value: 'eggitarian',    label: 'Eggitarian',   icon: '🥚' },
                  { value: 'vegan',         label: 'Vegan',        icon: '🌱' },
                ].map(d => {
                  const active = lifestyleFormData.diet_preferences.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      className={`lif-diet-chip${active ? ' lif-diet-chip--active' : ''}`}
                      onClick={() => setLifestyleFormData(prev => ({
                        ...prev,
                        diet_preferences: active
                          ? prev.diet_preferences.filter(p => p !== d.value)
                          : [...prev.diet_preferences, d.value],
                      }))}
                      disabled={lifestyleLoading}
                    >
                      <span className="lif-diet-icon">{d.icon}</span>
                      {d.label}
                    </button>
                  );
                })}
              </div>

              {/* ── Allergies ── */}
              <div className="bmf-field">
                <label className="bmf-label">
                  Allergies / Intolerances <span className="bmf-optional">optional</span>
                </label>
                <input
                  type="text"
                  className="bmf-input"
                  name="allergies_intolerances"
                  value={lifestyleFormData.allergies_intolerances}
                  onChange={handleLifestyleChange}
                  placeholder="e.g. peanuts, shellfish, gluten, lactose"
                  disabled={lifestyleLoading}
                />
              </div>

              {/* ── Activity Level ── */}
              <div className="bmf-section-divider"><span>Activity Level</span></div>

              <div className="lif-activity-row">
                {[
                  { value: 'sedentary', label: 'Sedentary', icon: '🪑', hint: 'Little / no exercise' },
                  { value: 'light',     label: 'Light',     icon: '🚶', hint: '1–3 days/week'       },
                  { value: 'moderate',  label: 'Moderate',  icon: '🏃', hint: '3–5 days/week'       },
                  { value: 'active',    label: 'Active',    icon: '💪', hint: 'Daily / intense'     },
                ].map(a => (
                  <button
                    key={a.value}
                    type="button"
                    className={`lif-activity-card${lifestyleFormData.activity_level === a.value ? ' lif-activity-card--active' : ''}`}
                    onClick={() => setLifestyleFormData(prev => ({ ...prev, activity_level: a.value }))}
                    disabled={lifestyleLoading}
                  >
                    <span className="lif-activity-icon">{a.icon}</span>
                    <span className="lif-activity-label">{a.label}</span>
                    <span className="lif-activity-hint">{a.hint}</span>
                  </button>
                ))}
              </div>

              {/* Footer */}
              <div className="bmf-footer">
                <div className="bmf-footer-meta">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                  </svg>
                  Used to generate personalised protocol
                </div>
                <div className="bmf-footer-actions">
                  <button type="button" className="bmf-btn-cancel" onClick={() => setShowLifestyleForm(false)} disabled={lifestyleLoading}>
                    Cancel
                  </button>
                  <button type="submit" className="bmf-btn-save" disabled={lifestyleLoading}>
                    {lifestyleLoading ? 'Saving…' : (lifestyleInfo ? 'Update →' : 'Save →')}
                  </button>
                </div>
              </div>

            </form>
          </div>
        </div>
      )}








    </div>
  );
};

export default BodyMetricsView;
