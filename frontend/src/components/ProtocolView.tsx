import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { ApiCallError, apiFetch } from '../services/apiClient';
import { Patient, DashboardConfig } from '../types';
import { logger } from '../utils/logger';
import './ProtocolView.css';

interface ProtocolViewProps {
  patient: Patient;
  config: DashboardConfig;
  onBack: () => void;
}

interface Medication {
  name: string;
  dose: string;
  frequency: string;
  times: string[];
  frequency_pattern: string;
}

interface Supplement {
  name: string;
  dose: string;
  frequency: string;
  times: string[];
}

interface ActivityEntry {
  key: string;           // activity_library key e.g. "walking_slow"
  name: string;          // display name
  met_value: number;
  time: string;          // HH:MM
  duration: number;      // minutes
  frequency: string;     // "daily" | "6x_week" | ...
  weekly_calories: number;
}

interface ActivityLibraryItem {
  name: string;
  met_value: number;
  category: string;
  intensity: string;
  description: string;
}

interface BaselineForm {
  age: number | '';
  gender: string;
  height_cm: number | '';
  weight_kg: number | '';
  hba1c_pct: number | '';
  fasting_blood_glucose_mg_dl: number | '';
  triglycerides_mg_dl: number | '';
  hdl_cholesterol_mg_dl: number | '';
  ldl_cholesterol_mg_dl: number | '';
  bodyfat_pct: number | '';
  egfr_ml_min: number | '';
  creatinine_mg_dl: number | '';
  waist_circumference: number | '';
  neck_circumference: number | '';
  hip_circumference: number | '';
  vitamin_b12_pg_ml: number | '';
  vitamin_d_ng_ml: number | '';
  wake_time: string;
  sleep_time: string;
  work_start: string;
  work_end: string;
  diet_preferences: string[];
  cultural_food_preference: string;
  allergies_intolerances: string;
  activity_level: string;
  physical_activities: ActivityEntry[];
  medications: Medication[];
  supplements: Supplement[];
  contraindications: string[];
}

interface ProgramConfig {
  program_type: string;
  duration_weeks: number;
  calorie_deficit_kcal: number;
  meal_count: number;
  two_meal_choice: string;
  carb_strategy: string;
  carb_meal_selection: string;
}

interface TDEEPreview {
  tdee: number;
  bmr: number;
  adjusted_intake: number;
  deficit_kcal: number;
}

interface DeficitRange {
  min: number;
  max: number;
  recommended: number;
  target_weight_loss_kg?: number;
  weekly_target_kg?: number;
}

const EMPTY_BASELINE: BaselineForm = {
  age: '', gender: 'male', height_cm: '', weight_kg: '',
  hba1c_pct: '', fasting_blood_glucose_mg_dl: '', triglycerides_mg_dl: '',
  hdl_cholesterol_mg_dl: '', ldl_cholesterol_mg_dl: '', bodyfat_pct: '',
  egfr_ml_min: '', creatinine_mg_dl: '',
  waist_circumference: '', neck_circumference: '', hip_circumference: '',
  vitamin_b12_pg_ml: '', vitamin_d_ng_ml: '',
  wake_time: '07:00', sleep_time: '23:00', work_start: '09:00', work_end: '18:00',
  diet_preferences: [], cultural_food_preference: 'indian_vegetarian', allergies_intolerances: '', activity_level: 'sedentary',
  physical_activities: [],
  medications: [], supplements: [],
  contraindications: [],
};

const DEFAULT_PROGRAM: ProgramConfig = {
  program_type: 'intensive_remission',
  duration_weeks: 12,
  calorie_deficit_kcal: -600,
  meal_count: 3,
  two_meal_choice: 'breakfast_dinner',
  carb_strategy: 'distributed',
  carb_meal_selection: '',
};

const FREQ_SESSIONS: Record<string, number> = {
  daily: 7,
  '6x_week': 6,
  '5x_week': 5,
  '4x_week': 4,
  '3x_week': 3,
  '2x_week': 2,
  once_week: 1,
};

type Step = 'loading' | 'baseline' | 'validate' | 'review' | 'configure' | 'results';
type BaselineTab = 'demographics' | 'metabolic' | 'lifestyle' | 'medications' | 'supplements' | 'contraindications';
type ReviewTab = 'summary' | 'metabolic' | 'deficits' | 'meds_sups';
type ResultsTab = 'daily' | 'weekly' | 'safety' | 'summary';

function buildEnhancedBaseline(form: BaselineForm, patientName: string, patientId: string | number) {
  const n = (v: number | '') => v === '' ? null : Number(v);
  return {
    patient_profile: {
      demographics: {
        name: patientName,
        age: n(form.age),
        gender: form.gender,
        height_cm: n(form.height_cm),
        weight_kg: n(form.weight_kg),
        patient_id: String(patientId),
      },
      metabolic_baseline: {
        hba1c_pct: n(form.hba1c_pct),
        fasting_blood_glucose_mg_dl: n(form.fasting_blood_glucose_mg_dl),
        triglycerides_mg_dl: n(form.triglycerides_mg_dl),
        hdl_cholesterol_mg_dl: n(form.hdl_cholesterol_mg_dl),
        ldl_cholesterol_mg_dl: n(form.ldl_cholesterol_mg_dl),
        bodyfat_pct: n(form.bodyfat_pct),
        egfr_ml_min: n(form.egfr_ml_min),
        creatinine_mg_dl: n(form.creatinine_mg_dl),
      },
      lifestyle_constraints: {
        diet_preferences: form.diet_preferences,
        cultural_food_preference: form.cultural_food_preference,
        allergies_intolerances: form.allergies_intolerances,
        activity_level: form.activity_level,
        wake_time: form.wake_time,
        sleep_time: form.sleep_time,
        work_start: form.work_start,
        work_end: form.work_end,
        physical_activities: form.physical_activities.map(a => ({
          type: a.key,
          name: a.name,
          time: a.time,
          duration: a.duration,
          frequency: a.frequency,
          weekly_calories: a.weekly_calories,
        })),
      },
      current_medications: form.medications,
      current_supplements: form.supplements,
      lab_results: {
        vitamin_b12_pg_ml: n(form.vitamin_b12_pg_ml),
        vitamin_d_ng_ml: n(form.vitamin_d_ng_ml),
      },
      medical_contraindications: form.contraindications,
    },
  };
}

// ─── Navy Method Body Fat Calculator ─────────────────────────────────────────

function calcNavyBodyFat(gender: string, waist: number, neck: number, hip: number, height: number): number | null {
  if (!waist || !neck || !height) return null;
  if (waist <= neck) return null;
  try {
    if (gender === 'female') {
      if (!hip || waist + hip <= neck) return null;
      const bf = 495 / (1.29579 - 0.35004 * Math.log10(waist + hip - neck) + 0.22100 * Math.log10(height)) - 450;
      return Math.max(0, Math.min(60, Math.round(bf * 10) / 10));
    } else {
      const bf = 495 / (1.0324 - 0.19077 * Math.log10(waist - neck) + 0.15456 * Math.log10(height)) - 450;
      return Math.max(0, Math.min(60, Math.round(bf * 10) / 10));
    }
  } catch {
    return null;
  }
}

// ─── Medication sub-components ────────────────────────────────────────────────

function MedRow({ med, onEdit, onRemove }: { med: Medication; onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="pv-list-row">
      <div className="pv-list-row-info">
        <span className="pv-list-name">{med.name}</span>
        <span className="pv-list-detail">{med.dose} · {med.frequency.replace(/_/g, ' ')}</span>
        {med.times.length > 0 && <span className="pv-list-detail">@ {med.times.join(', ')}</span>}
      </div>
      <div className="pv-list-row-actions">
        <button className="pv-btn-icon" onClick={onEdit}>Edit</button>
        <button className="pv-btn-icon pv-btn-danger" onClick={onRemove}>Remove</button>
      </div>
    </div>
  );
}

function MedForm({ initial, onSave, onCancel }: {
  initial?: Medication;
  onSave: (m: Medication) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Medication>(initial ?? { name: '', dose: '', frequency: 'once_daily', times: [''], frequency_pattern: '' });
  const set = (k: keyof Medication, v: string | string[]) => setForm(f => ({ ...f, [k]: v }));

  const freqCount: Record<string, number> = {
    once_daily: 1, twice_daily: 2, thrice_daily: 3, custom_pattern: 0, as_needed: 0,
  };
  const count = freqCount[form.frequency] ?? 1;

  const updateTime = (i: number, v: string) => {
    const t = [...form.times];
    t[i] = v;
    set('times', t);
  };

  const handleFreqChange = (freq: string) => {
    const n = freqCount[freq] ?? 1;
    const times = Array.from({ length: n }, (_, i) => form.times[i] ?? '');
    setForm(f => ({ ...f, frequency: freq, times }));
  };

  return (
    <div className="pv-inline-form">
      <div className="pv-field-row">
        <label>Name<input className="pv-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Metformin" /></label>
        <label>Dose<input className="pv-input" value={form.dose} onChange={e => set('dose', e.target.value)} placeholder="e.g. 500mg" /></label>
      </div>
      <div className="pv-field-row">
        <label>Frequency
          <select className="pv-input" value={form.frequency} onChange={e => handleFreqChange(e.target.value)}>
            <option value="once_daily">Once daily</option>
            <option value="twice_daily">Twice daily</option>
            <option value="thrice_daily">Thrice daily</option>
            <option value="custom_pattern">Custom pattern</option>
            <option value="as_needed">As needed</option>
          </select>
        </label>
        {form.frequency === 'custom_pattern' && (
          <label>Pattern (B-L-D)<input className="pv-input" value={form.frequency_pattern} onChange={e => set('frequency_pattern', e.target.value)} placeholder="e.g. 0-0-1" /></label>
        )}
      </div>
      {count > 0 && (
        <div className="pv-field-row">
          {Array.from({ length: count }).map((_, i) => (
            <label key={i}>Time {i + 1}<input className="pv-input" type="time" value={form.times[i] ?? ''} onChange={e => updateTime(i, e.target.value)} /></label>
          ))}
        </div>
      )}
      <div className="pv-inline-form-actions">
        <button className="pv-btn pv-btn-primary" onClick={() => onSave(form)}>Save</button>
        <button className="pv-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// ─── Supplement sub-components ────────────────────────────────────────────────

function SupRow({ sup, onEdit, onRemove }: { sup: Supplement; onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="pv-list-row">
      <div className="pv-list-row-info">
        <span className="pv-list-name">{sup.name}</span>
        <span className="pv-list-detail">{sup.dose} · {sup.frequency.replace(/_/g, ' ')}</span>
      </div>
      <div className="pv-list-row-actions">
        <button className="pv-btn-icon" onClick={onEdit}>Edit</button>
        <button className="pv-btn-icon pv-btn-danger" onClick={onRemove}>Remove</button>
      </div>
    </div>
  );
}

function SupForm({ initial, onSave, onCancel }: {
  initial?: Supplement;
  onSave: (s: Supplement) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Supplement>(initial ?? { name: '', dose: '', frequency: 'once_daily', times: [''] });
  const set = (k: keyof Supplement, v: string | string[]) => setForm(f => ({ ...f, [k]: v }));
  return (
    <div className="pv-inline-form">
      <div className="pv-field-row">
        <label>Name<input className="pv-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Vitamin D3" /></label>
        <label>Dose<input className="pv-input" value={form.dose} onChange={e => set('dose', e.target.value)} placeholder="e.g. 2000 IU" /></label>
      </div>
      <div className="pv-field-row">
        <label>Frequency
          <select className="pv-input" value={form.frequency} onChange={e => set('frequency', e.target.value)}>
            <option value="once_daily">Once daily</option>
            <option value="twice_daily">Twice daily</option>
            <option value="thrice_daily">Thrice daily</option>
            <option value="as_needed">As needed</option>
          </select>
        </label>
        <label>Time<input className="pv-input" type="time" value={form.times[0] ?? ''} onChange={e => set('times', [e.target.value])} /></label>
      </div>
      <div className="pv-inline-form-actions">
        <button className="pv-btn pv-btn-primary" onClick={() => onSave(form)}>Save</button>
        <button className="pv-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// ─── Activity Manager sub-component ──────────────────────────────────────────

function ActivityManager({
  activities,
  activityLibrary,
  weightKg,
  onChange,
}: {
  activities: ActivityEntry[];
  activityLibrary: Record<string, ActivityLibraryItem>;
  weightKg: number | '';
  onChange: (acts: ActivityEntry[]) => void;
}) {
  const [newKey, setNewKey] = useState('');
  const [newTime, setNewTime] = useState('07:00');
  const [newDuration, setNewDuration] = useState(30);
  const [newFreq, setNewFreq] = useState('3x_week');

  const grouped = Object.entries(activityLibrary).reduce<Record<string, { key: string; item: ActivityLibraryItem }[]>>((acc, [key, item]) => {
    if (!acc[item.category]) acc[item.category] = [];
    acc[item.category].push({ key, item });
    return acc;
  }, {});

  const calcKcal = (met: number, duration: number, freq: string): number => {
    const wt = weightKg === '' ? 70 : Number(weightKg);
    const sessions = FREQ_SESSIONS[freq] ?? 3;
    return Math.round(met * wt * (duration / 60) * sessions);
  };

  const handleAdd = () => {
    if (!newKey || !activityLibrary[newKey]) return;
    const item = activityLibrary[newKey];
    const weekly_calories = calcKcal(item.met_value, newDuration, newFreq);
    onChange([...activities, {
      key: newKey,
      name: item.name,
      met_value: item.met_value,
      time: newTime,
      duration: newDuration,
      frequency: newFreq,
      weekly_calories,
    }]);
    setNewKey('');
  };

  const handleRemove = (i: number) => onChange(activities.filter((_, j) => j !== i));

  const selectedItem = newKey ? activityLibrary[newKey] : null;
  const previewKcal = selectedItem ? calcKcal(selectedItem.met_value, newDuration, newFreq) : 0;

  return (
    <div>
      {activities.map((act, i) => (
        <div key={i} className="pv-list-row">
          <div className="pv-list-row-info">
            <span className="pv-list-name">{act.name}</span>
            <span className="pv-list-detail">
              {act.duration} min · {act.frequency.replace(/_/g, ' ')} @ {act.time} · ~{act.weekly_calories} kcal/week
            </span>
          </div>
          <button className="pv-btn-icon pv-btn-danger" onClick={() => handleRemove(i)}>Remove</button>
        </div>
      ))}

      <div className="pv-activity-form">
        <div className="pv-field-row">
          <label style={{ flex: 2 }}>Activity
            <select className="pv-input" value={newKey} onChange={e => setNewKey(e.target.value)}>
              <option value="">Select activity…</option>
              {Object.entries(grouped).map(([cat, items]) => (
                <optgroup key={cat} label={cat.charAt(0).toUpperCase() + cat.slice(1)}>
                  {items.map(({ key, item }) => (
                    <option key={key} value={key}>{item.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>Time
            <input className="pv-input" type="time" value={newTime} onChange={e => setNewTime(e.target.value)} />
          </label>
        </div>
        <div className="pv-field-row">
          <label>Duration (min)
            <select className="pv-input" value={newDuration} onChange={e => setNewDuration(Number(e.target.value))}>
              {[5,10,15,20,25,30,35,40,45,50,55,60,75,90,120,150,180].map(d => (
                <option key={d} value={d}>{d} min</option>
              ))}
            </select>
          </label>
          <label>Frequency
            <select className="pv-input" value={newFreq} onChange={e => setNewFreq(e.target.value)}>
              <option value="daily">Daily (7×/week)</option>
              <option value="6x_week">6×/week</option>
              <option value="5x_week">5×/week</option>
              <option value="4x_week">4×/week</option>
              <option value="3x_week">3×/week</option>
              <option value="2x_week">2×/week</option>
              <option value="once_week">Once/week</option>
            </select>
          </label>
          {selectedItem && (
            <div className="pv-kcal-preview">
              <span className="pv-kcal-label">Est. weekly burn</span>
              <span className="pv-kcal-val">{previewKcal} kcal</span>
            </div>
          )}
        </div>
        <button className="pv-btn pv-btn-outline" onClick={handleAdd} disabled={!newKey}>
          + Add Activity
        </button>
      </div>
    </div>
  );
}

// ─── Risk card helper ─────────────────────────────────────────────────────────

function getRiskLevel(metric: string, value: number): 'green' | 'orange' | 'red' {
  switch (metric) {
    case 'bmi': return value > 30 ? 'red' : value > 25 ? 'orange' : 'green';
    case 'hba1c': return value >= 7 ? 'red' : value >= 6.5 ? 'orange' : 'green';
    case 'bodyfat': return value > 35 ? 'red' : value > 25 ? 'orange' : 'green';
    case 'egfr': return value < 60 ? 'red' : value < 90 ? 'orange' : 'green';
    case 'tg_hdl': return value > 3 ? 'red' : value > 2 ? 'orange' : 'green';
    case 'triglycerides': return value >= 200 ? 'red' : value >= 150 ? 'orange' : 'green';
    case 'hdl': return value < 40 ? 'red' : value < 50 ? 'orange' : 'green';
    default: return 'green';
  }
}

function RiskCard({ label, value, unit, metric }: { label: string; value: number | null; unit: string; metric: string }) {
  if (value == null) return null;
  const level = getRiskLevel(metric, value);
  return (
    <div className={`pv-risk-card pv-risk-${level}`}>
      <span className="pv-risk-label">{label}</span>
      <span className="pv-risk-val">{Math.round(value * 10) / 10}<small>{unit}</small></span>
      <span className="pv-risk-badge">{level === 'red' ? 'High Risk' : level === 'orange' ? 'Borderline' : 'Normal'}</span>
    </div>
  );
}

// ─── Protocol Viewer ─────────────────────────────────────────────────────────

function IcoClockSvg() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
    </svg>
  );
}
function IcoUtensilsSvg() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3z"/>
    </svg>
  );
}
function IcoActivitySvg() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
    </svg>
  );
}
function IcoPillSvg() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>
    </svg>
  );
}
function IcoShieldSvg() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
    </svg>
  );
}
function IcoAlertSvg() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
      <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  );
}

type PvwTabId = 'meals' | 'activity' | 'medicines' | 'protocol' | 'safety';

const PVW_TABS: { id: PvwTabId; label: string }[] = [
  { id: 'meals', label: 'Meals' },
  { id: 'activity', label: 'Activity' },
  { id: 'medicines', label: 'Medicines' },
  { id: 'protocol', label: 'Protocol' },
  { id: 'safety', label: 'Safety' },
];

function pvwParseTime(timeStr: string): Date {
  const now = new Date();
  const [time, meridiem] = timeStr.split(' ');
  let [hours, minutes] = time.split(':').map(Number);
  if (meridiem && meridiem.toLowerCase() === 'pm' && hours !== 12) hours += 12;
  if (meridiem && meridiem.toLowerCase() === 'am' && hours === 12) hours = 0;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes || 0, 0);
}

function pvwGetStatus(item: Record<string, unknown>, now: Date): 'current' | 'upcoming' | 'completed' {
  const timeWindow = item.timeWindow as string | undefined;
  const timeDisplay = item.timeDisplay as string | undefined;
  if (timeWindow) {
    const [startTimeStr, endTimeStr] = timeWindow.split(' - ');
    if (!startTimeStr || !endTimeStr) return 'upcoming';
    const startTime = pvwParseTime(startTimeStr);
    const endTime = pvwParseTime(endTimeStr);
    if (now > endTime) return 'completed';
    if (now >= startTime && now <= endTime) return 'current';
    return 'upcoming';
  } else if (timeDisplay) {
    const startTime = pvwParseTime(timeDisplay);
    const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);
    if (now > endTime) return 'completed';
    if (now >= startTime && now <= endTime) return 'current';
    return 'upcoming';
  }
  return 'upcoming';
}

function pvwApplyStatuses(data: Record<string, unknown>, now: Date): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  for (const planKey of ['mealPlan', 'activityPlan', 'medicationSchedule']) {
    const plan = copy[planKey] as Record<string, unknown> | undefined;
    if (plan?.dailySchedule) {
      (plan.dailySchedule as Record<string, unknown>[]).forEach(item => {
        item.status = pvwGetStatus(item, now);
      });
    }
  }
  return copy;
}

function pvwGetEmoji(key: string): string {
  const k = key.toLowerCase();
  if (k.includes('calories')) return '🔥';
  if (k.includes('protein')) return '💪';
  if (k.includes('fat')) return '💎';
  if (k.includes('carbs')) return '🧠';
  if (k.includes('duration')) return '⏱️';
  if (k.includes('intensity')) return '⚡️';
  return '🎯';
}

// ─── PvwHeader ────────────────────────────────────────────────────────────────

function PvwHeader({ patient, now }: { patient: Record<string, unknown>; now: Date }) {
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <>
      <div className="pvw-header-top">
        <div className="pvw-header-title">
          <h1>{String(patient.name ?? '')}</h1>
          <p>Age {String(patient.age ?? '')} / Diabetes Remission Protocol</p>
        </div>
        <div className="pvw-header-time">
          <IcoClockSvg /> {timeStr}
        </div>
      </div>
      <div className="pvw-progress-card">
        <div className="pvw-progress-header">
          <div className="pvw-progress-info">
            <div className="pvw-progress-text">{String(patient.currentPhase ?? '')} • Week {String(patient.currentWeek ?? '')}</div>
            <div className="pvw-progress-subtext">{String(patient.phaseGoal ?? '')}</div>
          </div>
          <div className="pvw-progress-percentage">
            <div className="pvw-progress-value">{String(patient.progressPercentage ?? '')}%</div>
            <div className="pvw-progress-label">Complete</div>
          </div>
        </div>
        <div className="pvw-progress-bar">
          <div className="pvw-progress-fill" style={{ width: `${patient.progressPercentage ?? 0}%` }} />
        </div>
        <p className="pvw-weekly-target">{String(patient.weeklyTarget ?? '')}</p>
      </div>
    </>
  );
}

// ─── PvwTimeslotCard ──────────────────────────────────────────────────────────

function PvwMedItemCard({ med }: { med: Record<string, unknown> }) {
  return (
    <div className="pvw-medicine-item-card">
      <div className="pvw-medicine-item-header">
        <span className="pvw-medicine-item-emoji">{String(med.emoji ?? '')}</span>
        <div className="pvw-medicine-item-info">
          <h4>{String(med.name ?? '')}</h4>
          <span>{String(med.instructions ?? '')}</span>
        </div>
        <span className="pvw-dose-badge">{String(med.dose ?? '')}</span>
      </div>
      <div className="pvw-medicine-item-details">
        <strong>Type:</strong> {String(med.type ?? '')} | <strong>Reason:</strong> {String(med.reason ?? '')}
      </div>
      {med.notes && (
        <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          Note: {String(med.notes)}
        </div>
      )}
    </div>
  );
}

function PvwTimeslotCard({ type, item }: { type: string; item: Record<string, unknown> }) {
  const [activeIdx, setActiveIdx] = useState(0);

  const targets = (item.nutritionalTargets ?? item.targets) as Record<string, unknown> | undefined;
  const examples = (item.exampleMeals ?? item.exampleRoutines ?? item.medications) as Record<string, unknown>[] | undefined;
  const status = String(item.status ?? 'upcoming');
  const titleText = String(
    item.mealType ?? item.activityType ??
    (item.timeSlot
      ? String(item.timeSlot).charAt(0).toUpperCase() + String(item.timeSlot).slice(1) + ' ' + type.charAt(0).toUpperCase() + type.slice(1, -1)
      : type)
  );
  const timeStr = String(item.timeWindow ?? item.timeDisplay ?? '');

  const TabIcon = type === 'medicines' ? IcoPillSvg : type === 'meals' ? IcoUtensilsSvg : IcoActivitySvg;

  const renderContent = () => {
    if ((type === 'meals' || type === 'activity') && examples && targets) {
      const ex = examples[activeIdx];
      const details = (type === 'meals'
        ? (ex?.nutritionalContent as Record<string, unknown>)
        : (ex?.details as Record<string, unknown>)) ?? {};

      return (
        <>
          <div className="pvw-targets-grid">
            {Object.entries(targets).map(([k, v]) => (
              <div key={k} className="pvw-target-item">
                <div className="pvw-target-emoji">{pvwGetEmoji(k)}</div>
                <div className="pvw-target-label">{k.replace('caloriesBurn', 'calories')}</div>
                <div className="pvw-target-value">{String(v)}</div>
              </div>
            ))}
          </div>
          <div className="pvw-card-carousel-wrapper">
            <div className="pvw-card-carousel-viewport">
              <div className="pvw-content-scroller">
                {ex && (
                  <div className="pvw-example-card">
                    <div className="pvw-example-card-header">
                      <span className="pvw-example-card-emoji">{String(ex.emoji ?? '')}</span>
                      <div>
                        <h4>{String(ex.name ?? '')}</h4>
                        {ex.culturalName && <div className="pvw-cultural-name">{String(ex.culturalName)}</div>}
                      </div>
                    </div>
                    <p className="pvw-description">{String(ex.description ?? '')}</p>
                    <div>
                      {Object.entries(details).map(([k, v]) => (
                        <div key={k} className="pvw-details-row">
                          <span>{k.charAt(0).toUpperCase() + k.slice(1)}</span>
                          <strong>{String(v)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            {examples.length > 1 && (
              <div className="pvw-carousel-dots">
                {examples.map((_, i) => (
                  <button
                    key={i}
                    className={`pvw-carousel-dot${i === activeIdx ? ' active' : ''}`}
                    aria-label={`Go to item ${i + 1}`}
                    onClick={() => setActiveIdx(i)}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      );
    }

    if (type === 'medicines' && examples) {
      const medications = examples.filter(m => m.type !== 'supplement');
      const supplements = examples.filter(m => m.type === 'supplement');
      return (
        <>
          {medications.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, color: 'var(--primary)', marginBottom: 8, fontSize: '0.9rem' }}>💊 Medications</div>
              {medications.map((med, i) => <PvwMedItemCard key={i} med={med} />)}
            </div>
          )}
          {supplements.length > 0 && (
            <div>
              <div style={{ fontWeight: 600, color: 'var(--primary)', marginBottom: 8, fontSize: '0.9rem' }}>🌿 Supplements</div>
              {supplements.map((med, i) => <PvwMedItemCard key={i} med={med} />)}
            </div>
          )}
        </>
      );
    }

    return null;
  };

  return (
    <div className={`pvw-timeslot-card status-${status}`}>
      <div className="pvw-timeslot-header">
        <div className="pvw-timeslot-title">
          <TabIcon />
          <div>
            <h3>{titleText}</h3>
            <div className="pvw-timeslot-time">{timeStr}</div>
          </div>
        </div>
        <div className={`pvw-status-badge ${status}`}>{status}</div>
      </div>
      <div className="pvw-timeslot-content">{renderContent()}</div>
    </div>
  );
}

// ─── PvwSharedTimeslot ────────────────────────────────────────────────────────

function PvwSharedTimeslot({
  type,
  schedule,
  isExpanded,
  onToggle,
}: {
  type: string;
  schedule: Record<string, unknown>[];
  isExpanded: boolean;
  onToggle: (expanded: boolean) => void;
}) {
  const getTimeValue = (item: Record<string, unknown>): number => {
    let timeStr = (item.startTime ?? item.timeWindow ?? item.timeDisplay ?? '') as string;
    if (timeStr.includes('-')) timeStr = timeStr.split('-')[0].trim();
    if (timeStr.match(/^\d{1,2}:\d{2}/)) {
      const [h, m] = timeStr.split(':').map(n => parseInt(n));
      return h * 60 + m;
    }
    const order: Record<string, number> = { morning: 360, afternoon: 720, evening: 1080, night: 1320 };
    return order[item.timeSlot as string] ?? 9999;
  };

  const sorted = [...schedule].sort((a, b) => getTimeValue(a) - getTimeValue(b));
  const items = isExpanded ? sorted : sorted.filter(i => i.status === 'current');
  const title = type === 'medicines' ? "Today's Medicines" : `Today's ${type.charAt(0).toUpperCase() + type.slice(1)}`;

  const renderBody = () => {
    if (items.length === 0 && !isExpanded) {
      const next = schedule.find(i => i.status === 'upcoming');
      if (next) {
        const nextLabel = String(
          next.mealType ?? next.activityType ??
          (next.timeSlot ? String(next.timeSlot).charAt(0).toUpperCase() + String(next.timeSlot).slice(1) : '')
        );
        const nextTime = String(next.timeWindow ?? next.timeDisplay ?? '');
        return (
          <div className="pvw-no-current-info">
            <span style={{ fontSize: '1.5rem' }}>⏰</span>
            <div>
              No current {type} scheduled.<br />
              Next: <strong>{nextLabel}</strong> at <strong>{nextTime}</strong>.
            </div>
          </div>
        );
      }
      return (
        <div className="pvw-no-current-info">
          <span style={{ fontSize: '1.5rem' }}>ℹ️</span>
          <div>No {type} scheduled for this time.</div>
        </div>
      );
    }
    return <>{items.map((item, i) => <PvwTimeslotCard key={i} type={type} item={item} />)}</>;
  };

  return (
    <>
      <div className="pvw-section-header">
        <h2>{title}</h2>
        <label className="pvw-view-toggle-label">
          <input
            type="checkbox"
            className="pvw-view-toggle-checkbox"
            checked={isExpanded}
            onChange={e => onToggle(e.target.checked)}
          />
          <span className="pvw-toggle-option">Current</span>
          <span className="pvw-toggle-option">All</span>
          <div className="pvw-view-toggle-knob" />
        </label>
      </div>
      {renderBody()}
    </>
  );
}

// ─── PvwProtocolTab ───────────────────────────────────────────────────────────

function PvwProtocolTab({ protocolOverview }: { protocolOverview: Record<string, unknown> }) {
  const completedStages = (protocolOverview.completedStages as Record<string, unknown>[] | undefined) ?? [];
  const currentStage = protocolOverview.currentStage as Record<string, unknown>;
  const upcomingStages = (protocolOverview.upcomingStages as Record<string, unknown>[] | undefined) ?? [];

  return (
    <>
      <div className="pvw-content-card">
        <h2>Protocol Overview</h2>
        <p>{String(protocolOverview.primaryObjective ?? '')}</p>
      </div>
      {completedStages.length > 0 && (
        <div className="pvw-content-card">
          <h2>Completed Stages</h2>
          {completedStages.map((s, i) => (
            <div key={i} style={{ marginBottom: 12, borderLeft: '2px solid var(--primary-light)', paddingLeft: 12 }}>
              <strong>✅ {String(s.name ?? '')}</strong>
              <p>{String(s.description ?? '')}</p>
            </div>
          ))}
        </div>
      )}
      <div className="pvw-content-card">
        <h2>Current Stage: {String(currentStage?.name ?? '')}</h2>
        <p>{String(currentStage?.description ?? '')}</p>
        <p style={{ marginTop: 8 }}><strong>Duration:</strong> {String(currentStage?.duration ?? '')}</p>
        <p><strong>Goal:</strong> {String(currentStage?.expectedOutcome ?? '')}</p>
      </div>
      <div className="pvw-content-card">
        <h2>Upcoming Stages</h2>
        {upcomingStages.map((s, i) => (
          <div key={i} style={{ marginBottom: 12, borderLeft: '2px solid var(--primary-light)', paddingLeft: 12 }}>
            <strong>{String(s.name ?? '')}</strong>
            <p>{String(s.description ?? '')}</p>
          </div>
        ))}
      </div>
      <div className="pvw-content-card">
        <h2>What is Remission?</h2>
        <p>{String(protocolOverview.remissionDefinition ?? '')}</p>
      </div>
    </>
  );
}

// ─── PvwSafetyTab ─────────────────────────────────────────────────────────────

function PvwSafetyTab({ safetyProtocol }: { safetyProtocol: Record<string, unknown> }) {
  const emergencySymptoms = (safetyProtocol.emergencySymptoms as string[] | undefined) ?? [];
  const cautionSymptoms = (safetyProtocol.cautionSymptoms as string[] | undefined) ?? [];
  const protocolLimits = (safetyProtocol.protocolLimits as Record<string, unknown> | undefined) ?? {};
  const contraindications = (safetyProtocol.contraindications as string[] | undefined) ?? [];

  return (
    <>
      <div className="pvw-content-card pvw-safety-card pvw-safety-emergency">
        <h2 className="pvw-safety-card-title"><IcoShieldSvg /> Emergency Symptoms</h2>
        <p>If you experience any of these, contact your doctor immediately.</p>
        <ul>{emergencySymptoms.map((s, i) => <li key={i}>{s}</li>)}</ul>
        <button className="pvw-emergency-btn">Call Emergency: {String(safetyProtocol.emergencyContact ?? '')}</button>
      </div>
      <div className="pvw-content-card pvw-safety-card pvw-safety-caution">
        <h2 className="pvw-safety-card-title"><IcoAlertSvg /> Caution Symptoms</h2>
        <p>Monitor these symptoms closely and report them if they persist.</p>
        <ul>{cautionSymptoms.map((s, i) => <li key={i}>{s}</li>)}</ul>
      </div>
      <div className="pvw-content-card">
        <h3>Protocol Limits</h3>
        <ul>
          {Object.entries(protocolLimits).map(([k, v]) => (
            <li key={k}>
              <strong>{k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}:</strong> {String(v)}
            </li>
          ))}
        </ul>
      </div>
      <div className="pvw-content-card">
        <h3>Contraindications</h3>
        <p>This protocol is NOT suitable for those with:</p>
        <ul>{contraindications.map((s, i) => <li key={i}>{s}</li>)}</ul>
      </div>
    </>
  );
}

// ─── ProtocolViewer ───────────────────────────────────────────────────────────

function ProtocolViewer({
  data,
}: {
  data: Record<string, unknown>;
  onGenerateClick: () => void;
}) {
  const [activeTab, setActiveTab] = useState<PvwTabId>('meals');
  const [expanded, setExpanded] = useState({ meals: false, activity: false, medicines: false });
  const [currentTime, setCurrentTime] = useState(new Date());

  const dataWithStatuses = useMemo(() => pvwApplyStatuses(data, currentTime), [data, currentTime]);

  useEffect(() => {
    const t = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  const patient = data.patient as Record<string, unknown>;

  const renderTab = () => {
    if (activeTab === 'meals') {
      const schedule = (dataWithStatuses.mealPlan as Record<string, unknown>)?.dailySchedule as Record<string, unknown>[];
      return (
        <PvwSharedTimeslot
          type="meals"
          schedule={schedule ?? []}
          isExpanded={expanded.meals}
          onToggle={v => setExpanded(p => ({ ...p, meals: v }))}
        />
      );
    }
    if (activeTab === 'activity') {
      const schedule = (dataWithStatuses.activityPlan as Record<string, unknown>)?.dailySchedule as Record<string, unknown>[];
      return (
        <PvwSharedTimeslot
          type="activity"
          schedule={schedule ?? []}
          isExpanded={expanded.activity}
          onToggle={v => setExpanded(p => ({ ...p, activity: v }))}
        />
      );
    }
    if (activeTab === 'medicines') {
      const schedule = (dataWithStatuses.medicationSchedule as Record<string, unknown>)?.dailySchedule as Record<string, unknown>[];
      return (
        <PvwSharedTimeslot
          type="medicines"
          schedule={schedule ?? []}
          isExpanded={expanded.medicines}
          onToggle={v => setExpanded(p => ({ ...p, medicines: v }))}
        />
      );
    }
    if (activeTab === 'protocol') {
      return <PvwProtocolTab protocolOverview={dataWithStatuses.protocolOverview as Record<string, unknown>} />;
    }
    if (activeTab === 'safety') {
      return <PvwSafetyTab safetyProtocol={dataWithStatuses.safetyProtocol as Record<string, unknown>} />;
    }
    return null;
  };

  return (
    <div className="pvw-viewer">
      <div className="pvw-header-section">
        <PvwHeader patient={patient} now={currentTime} />
      </div>
      <div className="pvw-tabs-container">
        <div className="pvw-tabs">
          {PVW_TABS.map(tab => (
            <button
              key={tab.id}
              className={`pvw-tab${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      <div className="pvw-main-content">
        {renderTab()}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ProtocolView({ patient, config: _config, onBack }: ProtocolViewProps) {
  // Viewer mode state
  const [mode, setMode] = useState<'viewer' | 'generator'>('viewer');
  const [viewerData, setViewerData] = useState<Record<string, unknown> | null>(null);
  const [viewerLoading, setViewerLoading] = useState(true);
  const [viewerError, setViewerError] = useState<string | null>(null);

  const [step, setStep] = useState<Step>('loading');
  const [baselineTab, setBaselineTab] = useState<BaselineTab>('demographics');
  const [reviewTab, setReviewTab] = useState<ReviewTab>('summary');
  const [resultsTab, setResultsTab] = useState<ResultsTab>('daily');
  const [form, setForm] = useState<BaselineForm>(EMPTY_BASELINE);
  const [programConfig, setProgramConfig] = useState<ProgramConfig>(DEFAULT_PROGRAM);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<{ valid: boolean; errors: string[]; warnings: string[] } | null>(null);
  const [validating, setValidating] = useState(false);
  const [tdeePreview, setTdeePreview] = useState<TDEEPreview | null>(null);
  const [deficitRange, setDeficitRange] = useState<DeficitRange | null>(null);
  const [reviewDeficit, setReviewDeficit] = useState<DeficitRange | null>(null);
  const [recommendedSupplements, setRecommendedSupplements] = useState<unknown[]>([]);
  const [generating, setGenerating] = useState(false);
  const [protocol, setProtocol] = useState<Record<string, unknown> | null>(null);
  const [weeklyProgression, setWeeklyProgression] = useState<Record<string, unknown> | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Activity library
  const [activityLibrary, setActivityLibrary] = useState<Record<string, ActivityLibraryItem>>({});

  // Debounce ref for slider-triggered TDEE updates
  const sliderDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [bodyFatCalculated, setBodyFatCalculated] = useState(false);

  // Medication/supplement editing state
  const [addingMed, setAddingMed] = useState(false);
  const [editingMedIdx, setEditingMedIdx] = useState<number | null>(null);
  const [addingSup, setAddingSup] = useState(false);
  const [editingSupIdx, setEditingSupIdx] = useState<number | null>(null);

  const setField = <K extends keyof BaselineForm>(k: K, v: BaselineForm[K]) =>
    setForm(f => ({ ...f, [k]: v }));

  // ── Load existing protocol for viewer on mount ──
  useEffect(() => {
    const fetchProtocol = async () => {
      try {
        const d = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/protocol/${patient.id}`));
        if (d.status === 201 || (!d.patient && !d.mealPlan)) {
          setViewerError('No protocol assigned yet');
        } else {
          setViewerData(d);
        }
      } catch (e) {
        if (e instanceof ApiCallError && e.statusCode === 404) {
          setViewerError('No protocol assigned yet');
          return;
        }
        setViewerError(e instanceof Error ? e.message : 'Failed to load protocol');
      } finally {
        setViewerLoading(false);
      }
    };
    fetchProtocol();
  }, [patient.id]);

  // ── Load patient data + activity library on mount ──
  useEffect(() => {
    const load = async () => {
      // Load activity library
      try {
        const libData = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/protocol/policy/activity_library`));
        setActivityLibrary(libData.activities ?? libData);
      } catch { /* silent */ }

      // Load patient data
      try {
        const data = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/users/${patient.id}/bootstrap`));
        if (data.form_data) {
          const fd = data.form_data;
          const demo = fd.demographics ?? fd;
          const meta = fd.metabolic ?? fd;
          const labs = fd.lab_results ?? fd;
          const life = fd.lifestyle ?? fd;
          const body = fd.body_measurements ?? fd;
          const meds = fd.medications ?? [];
          const sups = fd.supplements ?? [];
          setForm(prev => ({
            ...prev,
            age: demo.age ?? prev.age,
            gender: demo.gender ?? prev.gender,
            height_cm: demo.height_cm ?? prev.height_cm,
            weight_kg: demo.weight_kg ?? prev.weight_kg,
            hba1c_pct: meta.hba1c_pct ?? prev.hba1c_pct,
            fasting_blood_glucose_mg_dl: meta.fbg_mgdl ?? meta.fasting_blood_glucose_mg_dl ?? prev.fasting_blood_glucose_mg_dl,
            triglycerides_mg_dl: meta.tg_mg_dl ?? meta.triglycerides_mg_dl ?? prev.triglycerides_mg_dl,
            hdl_cholesterol_mg_dl: meta.hdl_mg_dl ?? meta.hdl_cholesterol_mg_dl ?? prev.hdl_cholesterol_mg_dl,
            ldl_cholesterol_mg_dl: meta.ldl_mg_dl ?? meta.ldl_cholesterol_mg_dl ?? prev.ldl_cholesterol_mg_dl,
            bodyfat_pct: meta.bodyfat_pct ?? prev.bodyfat_pct,
            egfr_ml_min: meta.egfr ?? meta.egfr_ml_min ?? prev.egfr_ml_min,
            creatinine_mg_dl: meta.creatinine_mg_dl ?? prev.creatinine_mg_dl,
            waist_circumference: body.waist_cm ?? body.waist_circumference ?? prev.waist_circumference,
            neck_circumference: body.neck_cm ?? body.neck_circumference ?? prev.neck_circumference,
            hip_circumference: body.hip_cm ?? body.hip_circumference ?? prev.hip_circumference,
            vitamin_b12_pg_ml: labs.vitamin_b12 ?? labs.vitamin_b12_pg_ml ?? prev.vitamin_b12_pg_ml,
            vitamin_d_ng_ml: labs.vitamin_d ?? labs.vitamin_d_ng_ml ?? prev.vitamin_d_ng_ml,
            wake_time: life.wake_time ?? prev.wake_time,
            sleep_time: life.sleep_time ?? prev.sleep_time,
            work_start: life.work_start ?? prev.work_start,
            work_end: life.work_end ?? prev.work_end,
            diet_preferences: life.diet_preferences ?? prev.diet_preferences,
            cultural_food_preference: life.cultural_food_preference ?? prev.cultural_food_preference,
            allergies_intolerances: life.allergies_intolerances ?? prev.allergies_intolerances,
            activity_level: life.activity_level ?? prev.activity_level,
            physical_activities: life.physical_activities ?? prev.physical_activities,
            medications: meds,
            supplements: sups,
            contraindications: fd.contraindications ?? prev.contraindications,
          }));
        }
        setStep('baseline');
      } catch (e) {
        logger.error('Protocol load error:', e);
        setLoadError(e instanceof Error ? e.message : 'Failed to load patient data');
        setStep('baseline');
      }
    };
    load();
  }, [patient.id]);

  // ── TDEE preview (debounced) ──
  const fetchTDEE = useCallback(async (f: BaselineForm, pc: ProgramConfig) => {
    if (!f.weight_kg || !f.height_cm || !f.age) return;
    try {
      const d = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/protocol/preview_params`), {
        method: 'POST',
        body: JSON.stringify({
          enhanced_baseline: buildEnhancedBaseline(f, patient.name, patient.id),
          program_config: { ...pc },
        }),
      });
      setTdeePreview(d.preview ?? d);
    } catch { /* silent */ }
  }, [patient.id, patient.name]);

  const fetchDeficitRange = useCallback(async (f: BaselineForm) => {
    if (!f.weight_kg || !f.age) return;
    try {
      const d = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/protocol/calculate_deficit_recommendations`), {
        method: 'POST',
        body: JSON.stringify({ enhanced_baseline: buildEnhancedBaseline(f, patient.name, patient.id) }),
      });
      return d.deficit_range ?? d;
    } catch { /* silent */ }
    return null;
  }, [patient.id, patient.name]);

  useEffect(() => {
    if (step !== 'configure') return;
    const t = setTimeout(() => {
      void (async () => {
        fetchTDEE(form, programConfig);
        const r = await fetchDeficitRange(form);
        if (r) setDeficitRange(r);
      })();
    }, 600);
    return () => clearTimeout(t);
  }, [step, form, programConfig, fetchTDEE, fetchDeficitRange]);

  // ── Load review data when entering review step ──
  useEffect(() => {
    if (step !== 'review') return;
    const loadReview = async () => {
      // Deficit recommendations
      const dr = await fetchDeficitRange(form);
      if (dr) setReviewDeficit(dr);

      // Supplement recommendations
      try {
        const d = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/protocol/analyze_supplements`), {
          method: 'POST',
          body: JSON.stringify({ enhanced_baseline: buildEnhancedBaseline(form, patient.name, patient.id) }),
        });
        const recs = d.recommended_supplements ?? d.supplements ?? d.recommendations ?? [];
        setRecommendedSupplements(Array.isArray(recs) ? recs : []);
      } catch { /* silent */ }
    };
    loadReview();
  }, [step, fetchDeficitRange, form, patient.id, patient.name]);

  // ── Validate (auto-trigger when step === 'validate') ──
  const handleValidate = async () => {
    setValidating(true);
    setValidationResult(null);
    try {
      const d = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/protocol/validate_baseline`), {
        method: 'POST',
        body: JSON.stringify({ enhanced_baseline: buildEnhancedBaseline(form, patient.name, patient.id) }),
      });
      const result = d.validation ?? d;
      setValidationResult(result);
    } catch {
      setValidationResult({ valid: false, errors: ['Validation request failed'], warnings: [] });
    } finally {
      setValidating(false);
    }
  };

  useEffect(() => {
    if (step === 'validate' && !validationResult && !validating) {
      void handleValidate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // ── Generate ──
  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const mealPlanConfig: Record<string, unknown> = {
        meal_count: programConfig.meal_count,
        carb_strategy: programConfig.carb_strategy,
      };
      if (programConfig.meal_count === 2) {
        mealPlanConfig.two_meal_choice = programConfig.two_meal_choice;
      }
      if (programConfig.carb_strategy !== 'distributed' && programConfig.carb_meal_selection) {
        mealPlanConfig.carb_meal_selection = programConfig.carb_meal_selection;
      }

      const payload = {
        enhanced_baseline: buildEnhancedBaseline(form, patient.name, patient.id),
        doctor_decisions: { calorie_deficit_kcal: programConfig.calorie_deficit_kcal },
        program_config: {
          duration_weeks: programConfig.duration_weeks,
          program_type: programConfig.program_type,
          meal_planning: mealPlanConfig,
        },
        patient_id: String(patient.id),
      };
      const d = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/protocol/protocol/generate_complete`), {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setProtocol(d.protocol ?? d);
      setWeeklyProgression(d.weekly_progression ?? null);
      setStep('results');
    } catch (e) {
      logger.error('Protocol generation error:', e);
      setLoadError(e instanceof Error ? e.message : 'Protocol generation failed');
    } finally {
      setGenerating(false);
    }
  };

  // ── Save ──
  const handleSave = async () => {
    setSaveStatus('saving');
    try {
      await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/protocol/${patient.id}`), {
        method: 'POST',
        body: JSON.stringify({ protocol }),
      });
      setSaveStatus('saved');
    } catch {
      setSaveStatus('error');
    }
  };

  // ── Body fat calculator ──
  const handleCalcBodyFat = () => {
    const bf = calcNavyBodyFat(
      form.gender,
      Number(form.waist_circumference),
      Number(form.neck_circumference),
      Number(form.hip_circumference),
      Number(form.height_cm),
    );
    if (bf !== null) { setField('bodyfat_pct', bf); setBodyFatCalculated(true); }
    else setLoadError('Please enter valid waist, neck' + (form.gender === 'female' ? ', hip,' : '') + ' and height values.');
  };

  const toggleContra = (key: string) => {
    setForm(f => ({
      ...f,
      contraindications: f.contraindications.includes(key)
        ? f.contraindications.filter(c => c !== key)
        : [...f.contraindications, key],
    }));
  };

  const toggleDiet = (pref: string) => {
    setForm(f => ({
      ...f,
      diet_preferences: f.diet_preferences.includes(pref)
        ? f.diet_preferences.filter(p => p !== pref)
        : [...f.diet_preferences, pref],
    }));
  };

  // ── Step progress bar ──
  const STEPS = [
    { id: 'baseline', label: 'Baseline' },
    { id: 'validate', label: 'Validate' },
    { id: 'review', label: 'Review' },
    { id: 'configure', label: 'Configure' },
    { id: 'results', label: 'Results' },
  ];
  const currentStepIdx = STEPS.findIndex(s => s.id === step);

  // ── BMI helper ──
  const bmi = (form.weight_kg !== '' && form.height_cm !== '')
    ? Math.round((Number(form.weight_kg) / Math.pow(Number(form.height_cm) / 100, 2)) * 10) / 10
    : null;

  const tgHdlRatio = (form.triglycerides_mg_dl !== '' && form.hdl_cholesterol_mg_dl !== '' && Number(form.hdl_cholesterol_mg_dl) > 0)
    ? Math.round((Number(form.triglycerides_mg_dl) / Number(form.hdl_cholesterol_mg_dl)) * 100) / 100
    : null;

  // ── Meal options based on count ──
  const getMealOptions = () => {
    if (programConfig.meal_count === 1) return [{ value: 'dinner', label: 'Dinner' }];
    if (programConfig.meal_count === 2) {
      if (programConfig.two_meal_choice === 'breakfast_lunch') return [{ value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }];
      if (programConfig.two_meal_choice === 'breakfast_dinner') return [{ value: 'breakfast', label: 'Breakfast' }, { value: 'dinner', label: 'Dinner' }];
      return [{ value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }];
    }
    return [{ value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }];
  };

  // ── Render ──

  // Viewer mode (default)
  if (mode === 'viewer') {
    return (
      <div className="pv-root">
        <div className="pv-header pv-header--viewer">
          <button className="pv-btn" onClick={onBack}>← Back</button>
          <button className="pv-btn pv-btn-primary" onClick={() => setMode('generator')}>
            Generate Protocol
          </button>
        </div>
        {viewerLoading ? (
          <div className="pv-loading">
            <div className="pv-spinner" />
            <p>Loading protocol…</p>
          </div>
        ) : viewerData ? (
          <ProtocolViewer data={viewerData} onGenerateClick={() => setMode('generator')} />
        ) : (
          <div className="pv-empty-viewer">
            <p>{viewerError ?? 'No protocol assigned yet.'}</p>
            <button className="pv-btn pv-btn-primary" onClick={() => setMode('generator')}>
              Generate Protocol
            </button>
          </div>
        )}
      </div>
    );
  }

  // Generator mode
  if (step === 'loading') {
    return (
      <div className="pv-root">
        <div className="pv-loading">
          <div className="pv-spinner" />
          <p>Loading patient data…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pv-root pv-root--generator">
      {/* Header */}
      <div className="pv-header">
        <button className="pv-btn" onClick={() => setMode('viewer')}>← Back to Protocol</button>
        <h2>Protocol Generator</h2>
        <span className="pv-patient-name">{patient.name}</span>
      </div>

      {loadError && (
        <div className="pv-banner pv-banner-warn">
          Could not auto-load patient data: {loadError}. You can fill in the fields manually.
        </div>
      )}

      {/* Step progress */}
      <div className="pv-steps">
        {STEPS.map((s, i) => (
          <div key={s.id} className={`pv-step ${i < currentStepIdx ? 'pv-step-done' : i === currentStepIdx ? 'pv-step-active' : ''}`}>
            <div className="pv-step-circle">{i < currentStepIdx ? '✓' : i + 1}</div>
            <span>{s.label}</span>
          </div>
        ))}
      </div>

      {/* ── Step: Baseline ── */}
      {step === 'baseline' && (
        <div className="pv-card">
          <div className="pv-wizard-header">
            <h2>Step 2: Enhanced Patient Baseline Assessment</h2>
            <p className="pv-step-description">Enter comprehensive patient data for metabolic assessment</p>
          </div>

          {/* Demographics */}
          <div className="pv-section-title">Demographics</div>
          <div className="pv-form-grid">
            <div className="pv-form-group">
              <label>Age</label>
              <input className="pv-input" type="number" min={18} max={100} value={form.age} onChange={e => setField('age', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>Gender</label>
              <select className="pv-input" value={form.gender} onChange={e => setField('gender', e.target.value)}>
                <option value="">Select gender...</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <div className="pv-form-group">
              <label>Height (cm)</label>
              <input className="pv-input" type="number" min={140} max={220} value={form.height_cm} onChange={e => setField('height_cm', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>Weight (kg)</label>
              <input className="pv-input" type="number" min={40} max={200} value={form.weight_kg} onChange={e => setField('weight_kg', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
          </div>
          {bmi && <div className="pv-bmi-display">BMI: <strong>{bmi}</strong></div>}

          {/* Metabolic Parameters */}
          <div className="pv-section-title">Metabolic Parameters</div>
          <div className="pv-form-grid">
            <div className="pv-form-group">
              <label>HbA1c (%)</label>
              <input className="pv-input" type="number" step="0.1" value={form.hba1c_pct} onChange={e => setField('hba1c_pct', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>Fasting Blood Glucose (mg/dL)</label>
              <input className="pv-input" type="number" value={form.fasting_blood_glucose_mg_dl} onChange={e => setField('fasting_blood_glucose_mg_dl', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>Triglycerides (mg/dL)</label>
              <input className="pv-input" type="number" value={form.triglycerides_mg_dl} onChange={e => setField('triglycerides_mg_dl', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>HDL Cholesterol (mg/dL)</label>
              <input className="pv-input" type="number" value={form.hdl_cholesterol_mg_dl} onChange={e => setField('hdl_cholesterol_mg_dl', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>LDL Cholesterol (mg/dL)</label>
              <input className="pv-input" type="number" value={form.ldl_cholesterol_mg_dl} onChange={e => setField('ldl_cholesterol_mg_dl', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>Body Fat (%) <span id="bodyfatCalculatedBadge" className="pv-calculated-badge" style={{ display: bodyFatCalculated ? 'inline' : 'none' }}>Calculated</span></label>
              <input className="pv-input" type="number" step="0.1" value={form.bodyfat_pct} onChange={e => setField('bodyfat_pct', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>eGFR (mL/min/1.73m²)</label>
              <input className="pv-input" type="number" value={form.egfr_ml_min} onChange={e => setField('egfr_ml_min', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
            <div className="pv-form-group">
              <label>Creatinine (mg/dL)</label>
              <input className="pv-input" type="number" step="0.01" value={form.creatinine_mg_dl} onChange={e => setField('creatinine_mg_dl', e.target.value === '' ? '' : Number(e.target.value))} />
            </div>
          </div>

          {/* Body Measurements */}
          <div className="pv-section-title">
            Body Measurements <span style={{ fontWeight: 'normal', fontSize: '0.9em', color: '#95a5a6' }}>(Optional - used to calculate body fat if not available)</span>
          </div>
          <div className="pv-form-grid">
            <div className="pv-form-group">
              <label>Waist Circumference (cm)</label>
              <input className="pv-input" type="number" step="any" min={50} max={200} value={form.waist_circumference} onChange={e => setField('waist_circumference', e.target.value === '' ? '' : Number(e.target.value))} />
              <small className="pv-field-hint">At navel for men, narrowest point for women</small>
            </div>
            <div className="pv-form-group">
              <label>Neck Circumference (cm)</label>
              <input className="pv-input" type="number" step="any" min={20} max={60} value={form.neck_circumference} onChange={e => setField('neck_circumference', e.target.value === '' ? '' : Number(e.target.value))} />
              <small className="pv-field-hint">Below larynx</small>
            </div>
            {form.gender === 'female' && (
              <div className="pv-form-group">
                <label>Hip Circumference (cm)</label>
                <input className="pv-input" type="number" step="any" min={50} max={200} value={form.hip_circumference} onChange={e => setField('hip_circumference', e.target.value === '' ? '' : Number(e.target.value))} placeholder="At widest point" />
                <small className="pv-field-hint">At widest point (required for females)</small>
              </div>
            )}
            <div className="pv-form-group pv-calc-btn-group">
              <label style={{ visibility: 'hidden' }}>Action</label>
              <button type="button" className="pv-btn pv-btn-calc" onClick={handleCalcBodyFat}>Calculate Body Fat %</button>
            </div>
          </div>

          {/* Current Medications */}
          <div className="pv-section-title">Current Medications</div>
          <div className="pv-medication-list">
            {form.medications.length === 0 && !addingMed && (
              <p className="pv-empty-msg">No medications added yet</p>
            )}
            {form.medications.map((med, i) => (
              editingMedIdx === i
                ? <MedForm key={i} initial={med} onSave={m => { const meds = [...form.medications]; meds[i] = m; setField('medications', meds); setEditingMedIdx(null); }} onCancel={() => setEditingMedIdx(null)} />
                : <MedRow key={i} med={med} onEdit={() => setEditingMedIdx(i)} onRemove={() => setField('medications', form.medications.filter((_, j) => j !== i))} />
            ))}
          </div>
          <div className="pv-add-medication">
            {addingMed
              ? <MedForm onSave={m => { setField('medications', [...form.medications, m]); setAddingMed(false); }} onCancel={() => setAddingMed(false)} />
              : <button className="pv-btn pv-btn-outline" onClick={() => setAddingMed(true)}>+ Add Medication</button>
            }
          </div>

          {/* Current Supplements */}
          <div className="pv-section-title">Current Supplements</div>
          <div className="pv-medication-list">
            {form.supplements.length === 0 && !addingSup && (
              <p className="pv-empty-msg">No supplements added yet</p>
            )}
            {form.supplements.map((sup, i) => (
              editingSupIdx === i
                ? <SupForm key={i} initial={sup} onSave={s => { const sups = [...form.supplements]; sups[i] = s; setField('supplements', sups); setEditingSupIdx(null); }} onCancel={() => setEditingSupIdx(null)} />
                : <SupRow key={i} sup={sup} onEdit={() => setEditingSupIdx(i)} onRemove={() => setField('supplements', form.supplements.filter((_, j) => j !== i))} />
            ))}
          </div>
          <div className="pv-add-medication">
            {addingSup
              ? <SupForm onSave={s => { setField('supplements', [...form.supplements, s]); setAddingSup(false); }} onCancel={() => setAddingSup(false)} />
              : <button className="pv-btn pv-btn-outline" onClick={() => setAddingSup(true)}>+ Add Supplement</button>
            }
          </div>

          {/* Laboratory Results */}
          <div className="pv-section-title">
            Laboratory Results <span style={{ fontWeight: 'normal', fontSize: '0.9em', color: '#95a5a6' }}>(Optional - Required for evidence-based supplement recommendations)</span>
          </div>
          <div className="pv-form-grid">
            <div className="pv-form-group">
              <label>Vitamin B12 (pg/mL)</label>
              <input className="pv-input" type="number" step="any" min={0} max={2000} value={form.vitamin_b12_pg_ml} onChange={e => setField('vitamin_b12_pg_ml', e.target.value === '' ? '' : Number(e.target.value))} />
              <small className="pv-field-hint">Normal: &gt;400 pg/mL, Deficient: &lt;200 pg/mL</small>
            </div>
            <div className="pv-form-group">
              <label>Vitamin D (ng/mL)</label>
              <input className="pv-input" type="number" step="any" min={0} max={150} value={form.vitamin_d_ng_ml} onChange={e => setField('vitamin_d_ng_ml', e.target.value === '' ? '' : Number(e.target.value))} />
              <small className="pv-field-hint">Optimal: &gt;30 ng/mL, Deficient: &lt;20 ng/mL</small>
            </div>
          </div>
          <small className="pv-field-hint" style={{ display: 'block', marginTop: '-10px', color: '#7f8c8d' }}>
            Note: Omega-3 supplementation is based on triglyceride levels (&gt;150 mg/dL)
          </small>

          {/* Physical Activities */}
          <div className="pv-section-title">Physical Activities</div>
          <ActivityManager
            activities={form.physical_activities}
            activityLibrary={activityLibrary}
            weightKg={form.weight_kg}
            onChange={acts => setField('physical_activities', acts)}
          />

          {/* Lifestyle Information */}
          <div className="pv-section-title">Lifestyle Information</div>
          <div className="pv-form-grid">
            <div className="pv-form-group">
              <label>Wake Time</label>
              <input className="pv-input" type="time" value={form.wake_time} onChange={e => setField('wake_time', e.target.value)} />
            </div>
            <div className="pv-form-group">
              <label>Sleep Time</label>
              <input className="pv-input" type="time" value={form.sleep_time} onChange={e => setField('sleep_time', e.target.value)} />
            </div>
            <div className="pv-form-group">
              <label>Work Start Time</label>
              <input className="pv-input" type="time" value={form.work_start} onChange={e => setField('work_start', e.target.value)} />
            </div>
            <div className="pv-form-group">
              <label>Work End Time</label>
              <input className="pv-input" type="time" value={form.work_end} onChange={e => setField('work_end', e.target.value)} />
            </div>
            <div className="pv-form-group pv-form-group-wide">
              <label>Diet Preferences (Select multiple)</label>
              <div className="pv-check-row" style={{ marginTop: '8px' }}>
                {[
                  { val: 'vegetarian', label: 'Vegetarian' },
                  { val: 'non_vegetarian', label: 'Non Vegetarian' },
                  { val: 'eggitarian', label: 'Eggitarian' },
                  { val: 'vegan', label: 'Vegan' },
                ].map(({ val, label }) => (
                  <label key={val} className="pv-check-label">
                    <input type="checkbox" checked={form.diet_preferences.includes(val)} onChange={() => toggleDiet(val)} />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <div className="pv-form-group pv-form-group-wide">
              <label>Allergies or Intolerances</label>
              <input className="pv-input" type="text" value={form.allergies_intolerances} onChange={e => setField('allergies_intolerances', e.target.value)} placeholder="e.g., peanuts, shellfish, gluten, lactose" />
              <small className="pv-field-hint">List any food allergies or intolerances to avoid in the protocol.</small>
            </div>
            <div className="pv-form-group">
              <label>Activity Level</label>
              <select className="pv-input" value={form.activity_level} onChange={e => setField('activity_level', e.target.value)}>
                <option value="">Select activity level...</option>
                <option value="sedentary">Sedentary</option>
                <option value="light">Light Activity</option>
                <option value="moderate">Moderate Activity</option>
                <option value="active">Very Active</option>
              </select>
            </div>
            <div className="pv-form-group">
              <label>Cultural Food Preference</label>
              <select className="pv-input" value={form.cultural_food_preference} onChange={e => setField('cultural_food_preference', e.target.value)}>
                <option value="indian_vegetarian">Indian Vegetarian</option>
                <option value="indian_continental">Indian Continental</option>
                <option value="south_indian">South Indian</option>
                <option value="north_indian">North Indian</option>
                <option value="mediterranean">Mediterranean</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          {/* Medical Contraindications */}
          <div className="pv-section-title">Medical Contraindications</div>
          <div className="pv-check-row">
            {[
              { key: 'gallstone_history', label: 'History of gallstones' },
              { key: 'cardiovascular_disease', label: 'Severe cardiovascular disease' },
              { key: 'kidney_disease', label: 'Chronic kidney disease' },
              { key: 'eating_disorder_history', label: 'History of eating disorders' },
            ].map(({ key, label }) => (
              <label key={key} className="pv-check-label">
                <input type="checkbox" checked={form.contraindications.includes(key)} onChange={() => toggleContra(key)} />
                {label}
              </label>
            ))}
          </div>

          {/* Footer */}
          <div className="pv-card-footer">
            <button className="pv-btn pv-btn-primary" onClick={() => { setValidationResult(null); setStep('validate'); }}>
              Generate Enhanced Baseline Profile →
            </button>
          </div>
        </div>
      )}

      {/* ── Step: Validate ── */}
      {step === 'validate' && (
        <div className="pv-card">
          <h3 className="pv-card-title">Validating Baseline Data</h3>
          <div className="pv-tab-content">
            {validating && (
              <div className="pv-loading-inline">
                <div className="pv-spinner-sm" />
                Running validation…
              </div>
            )}
            {!validating && validationResult && (
              <div className="pv-section">
                {validationResult.valid ? (
                  <div className="pv-banner" style={{ background: '#d1fae5', color: '#065f46', border: '1px solid #6ee7b7' }}>
                    ✓ Baseline is valid
                  </div>
                ) : (
                  <div className="pv-banner pv-banner-error">
                    {validationResult.errors.map((e, i) => <div key={i}>• {e}</div>)}
                  </div>
                )}
                {validationResult.warnings?.length > 0 && (
                  <div className="pv-banner pv-banner-warn" style={{ marginTop: 8 }}>
                    {validationResult.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="pv-card-footer">
            <button className="pv-btn" onClick={() => setStep('baseline')}>← Back to Baseline</button>
            {validating && (
              <button className="pv-btn pv-btn-primary" disabled>Validating…</button>
            )}
            {!validating && validationResult && !validationResult.valid && (
              <button className="pv-btn pv-btn-outline" onClick={() => void handleValidate()}>Retry</button>
            )}
            {!validating && validationResult?.valid && (
              <button className="pv-btn pv-btn-primary" onClick={() => setStep('review')}>Proceed to Review →</button>
            )}
          </div>
        </div>
      )}

      {/* ── Step: Review ── */}
      {step === 'review' && (
        <div className="pv-card">
          <div className="pv-tabs">
            {([
              { id: 'summary', label: 'Summary' },
              { id: 'metabolic', label: 'Metabolic Profile' },
              { id: 'deficits', label: 'Deficit Recommendations' },
              { id: 'meds_sups', label: 'Medications & Supplements' },
            ] as { id: ReviewTab; label: string }[]).map(t => (
              <button key={t.id} className={`pv-tab ${reviewTab === t.id ? 'pv-tab-active' : ''}`} onClick={() => setReviewTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>

          <div className="pv-tab-content">

            {reviewTab === 'summary' && (
              <div className="pv-section">
                <div className="pv-summary-grid">
                  {[
                    { label: 'Name', value: patient.name },
                    { label: 'Age', value: form.age !== '' ? `${form.age} years` : '—' },
                    { label: 'Gender', value: form.gender },
                    { label: 'Height', value: form.height_cm !== '' ? `${form.height_cm} cm` : '—' },
                    { label: 'Weight', value: form.weight_kg !== '' ? `${form.weight_kg} kg` : '—' },
                    { label: 'BMI', value: bmi ? String(bmi) : '—' },
                    { label: 'HbA1c', value: form.hba1c_pct !== '' ? `${form.hba1c_pct}%` : '—' },
                    { label: 'Fasting Glucose', value: form.fasting_blood_glucose_mg_dl !== '' ? `${form.fasting_blood_glucose_mg_dl} mg/dL` : '—' },
                    { label: 'Body Fat', value: form.bodyfat_pct !== '' ? `${form.bodyfat_pct}%` : '—' },
                    { label: 'Triglycerides', value: form.triglycerides_mg_dl !== '' ? `${form.triglycerides_mg_dl} mg/dL` : '—' },
                    { label: 'HDL', value: form.hdl_cholesterol_mg_dl !== '' ? `${form.hdl_cholesterol_mg_dl} mg/dL` : '—' },
                    { label: 'LDL', value: form.ldl_cholesterol_mg_dl !== '' ? `${form.ldl_cholesterol_mg_dl} mg/dL` : '—' },
                  ].map(({ label, value }) => (
                    <div key={label} className="pv-summary-item">
                      <span className="pv-summary-label">{label}</span>
                      <span className="pv-summary-value">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {reviewTab === 'metabolic' && (
              <div className="pv-section">
                <p className="pv-sub-section-title">Metabolic Risk Profile</p>
                <div className="pv-risk-grid">
                  <RiskCard label="BMI" value={bmi} unit="" metric="bmi" />
                  <RiskCard label="HbA1c" value={form.hba1c_pct !== '' ? Number(form.hba1c_pct) : null} unit="%" metric="hba1c" />
                  <RiskCard label="Body Fat" value={form.bodyfat_pct !== '' ? Number(form.bodyfat_pct) : null} unit="%" metric="bodyfat" />
                  <RiskCard label="eGFR" value={form.egfr_ml_min !== '' ? Number(form.egfr_ml_min) : null} unit=" mL/min" metric="egfr" />
                  <RiskCard label="TG/HDL Ratio" value={tgHdlRatio} unit="" metric="tg_hdl" />
                  <RiskCard label="Triglycerides" value={form.triglycerides_mg_dl !== '' ? Number(form.triglycerides_mg_dl) : null} unit=" mg/dL" metric="triglycerides" />
                  <RiskCard label="HDL" value={form.hdl_cholesterol_mg_dl !== '' ? Number(form.hdl_cholesterol_mg_dl) : null} unit=" mg/dL" metric="hdl" />
                </div>
                {form.contraindications.length > 0 && (
                  <>
                    <p className="pv-sub-section-title">Contraindications</p>
                    <div className="pv-contra-list">
                      {form.contraindications.map(c => (
                        <span key={c} className="pv-contra-tag">{c.replace(/_/g, ' ')}</span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {reviewTab === 'deficits' && (
              <div className="pv-section">
                {reviewDeficit ? (
                  <div className="pv-deficit-cards">
                    <div className="pv-deficit-card">
                      <span className="pv-deficit-label">Safe Range</span>
                      <span className="pv-deficit-val">{reviewDeficit.min} to {reviewDeficit.max} kcal/day</span>
                    </div>
                    <div className="pv-deficit-card pv-deficit-highlight">
                      <span className="pv-deficit-label">Recommended Deficit</span>
                      <span className="pv-deficit-val">{reviewDeficit.recommended} kcal/day</span>
                    </div>
                    {reviewDeficit.target_weight_loss_kg != null && (
                      <div className="pv-deficit-card">
                        <span className="pv-deficit-label">Target Weight Loss</span>
                        <span className="pv-deficit-val">{reviewDeficit.target_weight_loss_kg} kg over program</span>
                      </div>
                    )}
                    {reviewDeficit.weekly_target_kg != null && (
                      <div className="pv-deficit-card">
                        <span className="pv-deficit-label">Weekly Target</span>
                        <span className="pv-deficit-val">{reviewDeficit.weekly_target_kg} kg/week</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="pv-loading-inline"><div className="pv-spinner-sm" />Loading recommendations…</div>
                )}
              </div>
            )}

            {reviewTab === 'meds_sups' && (
              <div className="pv-section">
                <p className="pv-sub-section-title">Current Medications</p>
                {form.medications.length === 0
                  ? <p className="pv-empty-msg">No medications entered</p>
                  : form.medications.map((m, i) => (
                    <div key={i} className="pv-review-row">
                      <span className="pv-list-name">{m.name}</span>
                      <span className="pv-list-detail">{m.dose} · {m.frequency.replace(/_/g, ' ')}{m.times.length > 0 ? ` @ ${m.times.join(', ')}` : ''}</span>
                    </div>
                  ))
                }
                <p className="pv-sub-section-title">Current Supplements</p>
                {form.supplements.length === 0
                  ? <p className="pv-empty-msg">No supplements entered</p>
                  : form.supplements.map((s, i) => (
                    <div key={i} className="pv-review-row pv-review-row-sup">
                      <span className="pv-list-name">{s.name}</span>
                      <span className="pv-list-detail">{s.dose} · {s.frequency.replace(/_/g, ' ')}</span>
                    </div>
                  ))
                }
                {recommendedSupplements.length > 0 && (
                  <>
                    <p className="pv-sub-section-title">Recommended Supplements <span className="pv-hint">(Based on deficiency analysis)</span></p>
                    {recommendedSupplements.map((rec, i) => {
                      const r = rec as Record<string, unknown>;
                      const cat = String(r.category ?? r.reason_category ?? '');
                      return (
                        <div key={i} className={`pv-rec-sup pv-rec-${cat}`}>
                          <span className="pv-list-name">{String(r.name ?? r.supplement_name ?? '')}</span>
                          <span className="pv-list-detail">{String(r.dose ?? '')} · {String(r.timing ?? r.frequency ?? '')}</span>
                          {r.rationale != null && <span className="pv-rec-rationale">{String(r.rationale)}</span>}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="pv-card-footer">
            <button className="pv-btn" onClick={() => setStep('baseline')}>← Back to Baseline</button>
            <button className="pv-btn pv-btn-primary" onClick={() => setStep('configure')}>Approve & Continue →</button>
          </div>
        </div>
      )}

      {/* ── Step: Configure ── */}
      {step === 'configure' && (
        <div className="pv-card">
          <div className="pv-wizard-header">
            <h2>Step 4: Configure Protocol Parameters</h2>
            <p className="pv-step-description">Set program parameters and generate personalized protocol</p>
          </div>

          {/* Program Configuration */}
          <div className="pv-section-title">Program Configuration</div>
          <div className="pv-form-grid">
            <div className="pv-form-group">
              <label>Program Duration</label>
              <div className="pv-slider-container">
                <input
                  className="pv-slider"
                  type="range"
                  min={8}
                  max={24}
                  value={programConfig.duration_weeks}
                  onChange={e => {
                    const weeks = Number(e.target.value);
                    setProgramConfig(p => ({ ...p, duration_weeks: weeks }));
                    if (sliderDebounceRef.current) clearTimeout(sliderDebounceRef.current);
                    sliderDebounceRef.current = setTimeout(() => {
                      fetchTDEE(form, { ...programConfig, duration_weeks: weeks });
                    }, 400);
                  }}
                />
                <div className="pv-slider-value">{programConfig.duration_weeks} weeks</div>
              </div>
            </div>
            <div className="pv-form-group">
              <label>Program Type</label>
              <select className="pv-input" value={programConfig.program_type} onChange={e => setProgramConfig(p => ({ ...p, program_type: e.target.value }))}>
                <option value="intensive_remission">Intensive Remission</option>
                <option value="moderate_improvement">Moderate Improvement</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </div>
          </div>

          {/* Clinical Decisions */}
          <div className="pv-section-title">Clinical Decisions</div>
          <div className="pv-medication-list">
            <h4 style={{ margin: '0 0 8px', fontSize: '1rem', color: 'var(--r365-fg-2)' }}>Review and Modify Medications</h4>
            {form.medications.length === 0
              ? <p className="pv-empty-msg">No medications entered</p>
              : form.medications.map((m, i) => (
                <div key={i} className="pv-review-row">
                  <span className="pv-list-name">{m.name}</span>
                  <span className="pv-list-detail">{m.dose} · {m.frequency.replace(/_/g, ' ')}{m.times.length > 0 ? ` @ ${m.times.join(', ')}` : ''}</span>
                </div>
              ))
            }
          </div>

          {/* Calorie Deficit */}
          <div className="pv-form-grid" style={{ padding: '0 24px 16px' }}>
            <div className="pv-form-group" style={{ gridColumn: 'span 2' }}>
              <label>
                Daily Calorie Deficit
                {deficitRange && <span style={{ fontSize: '0.85em', color: '#27ae60', fontWeight: 'normal', marginLeft: '8px' }}>{deficitRange.recommended > 0 ? `Recommended: ${deficitRange.recommended} kcal/day` : ''}</span>}
              </label>
              <div className="pv-slider-container">
                <input
                  className="pv-slider"
                  type="range"
                  min={300}
                  max={900}
                  step={50}
                  value={Math.abs(programConfig.calorie_deficit_kcal)}
                  onChange={e => {
                    const deficit = -Number(e.target.value);
                    setProgramConfig(p => ({ ...p, calorie_deficit_kcal: deficit }));
                    if (sliderDebounceRef.current) clearTimeout(sliderDebounceRef.current);
                    sliderDebounceRef.current = setTimeout(() => {
                      fetchTDEE(form, { ...programConfig, calorie_deficit_kcal: deficit });
                    }, 400);
                  }}
                />
                <div className="pv-slider-value">{programConfig.calorie_deficit_kcal} kcal</div>
              </div>
              {deficitRange && <small style={{ color: '#3498db', fontSize: '0.85em' }}>Safe range: {deficitRange.min}–{deficitRange.max} kcal/day</small>}
            </div>
          </div>

          {/* TDEE Display Card */}
          {tdeePreview && (
            <div className="pv-tdee-display-card">
              <div className="pv-tdee-col">
                <div className="pv-tdee-label-text">TOTAL DAILY ENERGY EXPENDITURE</div>
                <div className="pv-tdee-big">{Math.round(tdeePreview.tdee)} kcal</div>
                <div className="pv-tdee-sub">Baseline Metabolism</div>
              </div>
              <div className="pv-tdee-col pv-tdee-col-right">
                <div className="pv-tdee-label-text">ADJUSTED INTAKE TARGET</div>
                <div className="pv-tdee-big pv-tdee-big-gold">{Math.round(tdeePreview.adjusted_intake)} kcal</div>
                <div className="pv-tdee-sub">TDEE - Deficit</div>
              </div>
            </div>
          )}

          {/* Meal Planning Configuration */}
          <div className="pv-section-title">Meal Planning Configuration</div>

          <div className="pv-config-section">
            <p className="pv-sub-section-title">Number of Meals Per Day</p>
            <div className="pv-meal-cards">
              {[
                { val: 1, icon: '🍽️', label: '1 Meal', sublabel: 'OMAD' },
                { val: 2, icon: '🍽️🍽️', label: '2 Meals', sublabel: '16:8 Fast' },
                { val: 3, icon: '🍽️🍽️🍽️', label: '3 Meals', sublabel: 'Traditional' },
              ].map(({ val, icon, label, sublabel }) => (
                <label key={val} className={`pv-meal-card ${programConfig.meal_count === val ? 'pv-meal-card-active' : ''}`} onClick={() => setProgramConfig(p => ({ ...p, meal_count: val }))}>
                  <input type="radio" name="mealCount" value={val} checked={programConfig.meal_count === val} onChange={() => {}} style={{ display: 'none' }} />
                  <div className="pv-meal-icon">{icon}</div>
                  <div className="pv-meal-card-label">{label}</div>
                  <div className="pv-meal-card-desc">{sublabel}</div>
                </label>
              ))}
            </div>
            {programConfig.meal_count === 3 && (
              <div style={{ marginTop: '10px', padding: '10px', background: '#ecf0f1', borderRadius: '5px', fontSize: '0.9em' }}>
                <strong>Traditional Pattern:</strong> Three meals per day with moderate fasting (12 hours)
              </div>
            )}

            {/* Two-meal choice */}
            {programConfig.meal_count === 2 && (
              <div className="pv-two-meal" style={{ marginTop: '16px' }}>
                <p className="pv-sub-section-title">Select Which 2 Meals to Eat</p>
                <div className="pv-meal-cards">
                  {[
                    { val: 'breakfast_lunch', label: 'Breakfast + Lunch', desc: 'Skip Dinner' },
                    { val: 'breakfast_dinner', label: 'Breakfast + Dinner', desc: 'Skip Lunch (16:8)' },
                    { val: 'lunch_dinner', label: 'Lunch + Dinner', desc: 'Skip Breakfast' },
                  ].map(({ val, label, desc }) => (
                    <label
                      key={val}
                      className={`pv-strategy-card ${programConfig.two_meal_choice === val ? 'pv-strategy-card-active' : ''}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setProgramConfig(p => ({ ...p, two_meal_choice: val }))}
                    >
                      <input type="radio" name="twoMealChoice" value={val} checked={programConfig.two_meal_choice === val} onChange={() => {}} style={{ marginRight: '10px' }} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{label}</div>
                        <div style={{ fontSize: '0.8em' }}>{desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Carb strategy */}
          <div className="pv-config-section">
            <p className="pv-sub-section-title">Carbohydrate Distribution Strategy</p>
            <div className="pv-carb-cards">
              {[
                { val: 'aggressive', icon: '⚡', label: 'Aggressive - All carbs in ONE meal', desc: 'Maximum insulin optimization - single insulin spike per day' },
                { val: 'moderate', icon: '⚖️', label: 'Moderate - Skip carbs in ONE meal', desc: 'Balanced insulin control - distribute carbs across other meals' },
                { val: 'distributed', icon: '📊', label: 'Distributed - Carbs in ALL meals', desc: 'Even distribution, easier compliance, stable blood sugar' },
              ].map(({ val, icon, label, desc }) => (
                <label
                  key={val}
                  className={`pv-strategy-card ${programConfig.carb_strategy === val ? 'pv-strategy-card-active' : ''}`}
                  onClick={() => setProgramConfig(p => ({ ...p, carb_strategy: val }))}
                >
                  <input type="radio" name="carbStrategy" value={val} checked={programConfig.carb_strategy === val} onChange={() => {}} style={{ marginRight: '10px' }} />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span className="pv-strategy-icon">{icon}</span>
                      <span className="pv-strategy-name">{label}</span>
                    </div>
                    <div className="pv-strategy-desc">{desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {/* Meal selection for aggressive/moderate */}
            {programConfig.carb_strategy !== 'distributed' && (
              <div className="pv-field-row" style={{ marginTop: 12 }}>
                <label>
                  {programConfig.carb_strategy === 'aggressive' ? 'Select Meal for Carbs' : 'Select Meal to Skip Carbs'}
                  <select className="pv-input" value={programConfig.carb_meal_selection} onChange={e => setProgramConfig(p => ({ ...p, carb_meal_selection: e.target.value }))}>
                    <option value="">Select meal…</option>
                    {getMealOptions().map(m => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          <div className="pv-card-footer">
            <button className="pv-btn" onClick={() => setStep('review')}>← Back to Baseline Review</button>
            <button className="pv-btn pv-btn-primary" onClick={handleGenerate} disabled={generating}>
              {generating ? 'Generating…' : 'Generate Complete Protocol →'}
            </button>
          </div>
        </div>
      )}

      {/* ── Step: Results ── */}
      {step === 'results' && protocol && (
        <div className="pv-card">
          <div className="pv-tabs">
            {([
              { id: 'daily', label: 'Daily Protocol' },
              { id: 'weekly', label: 'Weekly Projections' },
              { id: 'safety', label: 'Safety & Monitoring' },
              { id: 'summary', label: 'Program Summary' },
            ] as { id: ResultsTab; label: string }[]).map(t => (
              <button key={t.id} className={`pv-tab ${resultsTab === t.id ? 'pv-tab-active' : ''}`} onClick={() => setResultsTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>

          <div className="pv-tab-content">
            <ProtocolResults
              protocol={protocol}
              weeklyProgression={weeklyProgression}
              activeTab={resultsTab}
            />
          </div>

          <div className="pv-card-footer">
            <button className="pv-btn" onClick={() => setStep('configure')}>← Reconfigure</button>
            <button
              className={`pv-btn ${saveStatus === 'saved' ? 'pv-btn-success' : 'pv-btn-primary'}`}
              onClick={handleSave}
              disabled={saveStatus === 'saving' || saveStatus === 'saved'}
            >
              {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? '✓ Saved' : saveStatus === 'error' ? 'Retry Save' : 'Save Protocol'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Protocol Results Display ─────────────────────────────────────────────────

function ProtocolResults({
  protocol,
  weeklyProgression,
  activeTab,
}: {
  protocol: Record<string, unknown>;
  weeklyProgression: Record<string, unknown> | null;
  activeTab: ResultsTab;
}) {
  const p = protocol;
  const macros = (p.macro_targets ?? p.macros ?? p.daily_macros) as Record<string, unknown> | undefined;
  const phase = (p.metabolic_phase ?? p.phase ?? p.program_type) as string | undefined;
  const meds = (p.medication_schedule ?? p.medications ?? []) as unknown[];
  const sups = (p.supplement_plan ?? p.supplements ?? []) as unknown[];
  const meals = (p.meal_plan ?? p.meals ?? []) as unknown[];
  const activities = (p.activity_schedule ?? p.activities ?? []) as unknown[];
  const safety = (p.safety_protocol ?? p.safety ?? p.monitoring ?? {}) as Record<string, unknown>;
  const programSummary = (p.program_summary ?? p.summary ?? {}) as Record<string, unknown>;

  if (activeTab === 'daily') {
    return (
      <div className="pv-results">
        {phase && (
          <div className="pv-result-section">
            <h4>Program Phase</h4>
            <span className="pv-badge">{String(phase).replace(/_/g, ' ')}</span>
          </div>
        )}

        {macros && (
          <div className="pv-result-section">
            <h4>Daily Nutrition Targets</h4>
            <div className="pv-macro-row">
              {[
                { key: 'protein_g', label: 'Protein', unit: 'g', color: '#3b82f6' },
                { key: 'carb_g', label: 'Carbs', unit: 'g', color: '#f59e0b' },
                { key: 'fat_g', label: 'Fat', unit: 'g', color: '#10b981' },
                { key: 'total_calories', label: 'Calories', unit: 'kcal', color: '#8b5cf6' },
              ].map(({ key, label, unit, color }) => {
                const val = macros[key] ?? macros[key.replace('_g','s_g')] ?? macros[key+'s'];
                if (val == null) return null;
                return (
                  <div key={key} className="pv-macro-card" style={{ borderTop: `3px solid ${color}` }}>
                    <span className="pv-macro-label">{label}</span>
                    <span className="pv-macro-val">{Math.round(Number(val))}<small>{unit}</small></span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {meals.length > 0 && (
          <div className="pv-result-section">
            <h4>Daily Meal Plan</h4>
            <div className="pv-result-list">
              {meals.map((m, i) => {
                const meal = m as Record<string, unknown>;
                const foods = (meal.foods ?? meal.items ?? []) as unknown[];
                return (
                  <div key={i} className="pv-meal-result">
                    <div className="pv-meal-result-header">
                      <span className="pv-result-label">{String(meal.name ?? meal.meal_name ?? `Meal ${i + 1}`)}</span>
                      <span className="pv-result-detail">
                        {meal.time ? String(meal.time) : ''}
                        {meal.calories_kcal ? ` · ${Math.round(Number(meal.calories_kcal))} kcal` : ''}
                        {meal.protein_g ? ` · P: ${Math.round(Number(meal.protein_g))}g` : ''}
                        {meal.carbs_g ? ` · C: ${Math.round(Number(meal.carbs_g))}g` : ''}
                        {meal.fat_g ? ` · F: ${Math.round(Number(meal.fat_g))}g` : ''}
                      </span>
                    </div>
                    {foods.length > 0 && (
                      <div className="pv-meal-foods">
                        {foods.map((f, j) => {
                          const food = f as Record<string, unknown>;
                          return <span key={j} className="pv-food-chip">{String(food.name ?? food.item ?? f)}</span>;
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activities.length > 0 && (
          <div className="pv-result-section">
            <h4>Activity Schedule</h4>
            <div className="pv-result-list">
              {activities.map((a, i) => {
                const act = a as Record<string, unknown>;
                return (
                  <div key={i} className="pv-result-row">
                    <span className="pv-result-label">{String(act.name ?? act.type ?? '')}</span>
                    <span className="pv-result-detail">{String(act.time ?? '')} · {String(act.duration ?? '')} min · {String(act.frequency ?? '').replace(/_/g, ' ')}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {meds.length > 0 && (
          <div className="pv-result-section">
            <h4>Medication Schedule</h4>
            <div className="pv-result-list">
              {meds.map((m, i) => {
                const med = m as Record<string, unknown>;
                return (
                  <div key={i} className="pv-result-row">
                    <span className="pv-result-label">{String(med.name ?? '')}</span>
                    <span className="pv-result-detail">{String(med.dose ?? '')} · {String(med.timing ?? med.frequency ?? '')}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {sups.length > 0 && (
          <div className="pv-result-section">
            <h4>Supplement Plan</h4>
            <div className="pv-result-list">
              {sups.map((s, i) => {
                const sup = s as Record<string, unknown>;
                return (
                  <div key={i} className="pv-result-row">
                    <span className="pv-result-label">{String(sup.name ?? '')}</span>
                    <span className="pv-result-detail">{String(sup.dose ?? '')} · {String(sup.frequency ?? sup.timing ?? '')}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'weekly') {
    const weeks = weeklyProgression
      ? (weeklyProgression.weeks ?? weeklyProgression.weekly_targets ?? weeklyProgression) as unknown
      : null;
    const weekArr = Array.isArray(weeks) ? weeks : (weeklyProgression ? Object.entries(weeklyProgression) : []);

    return (
      <div className="pv-results">
        <div className="pv-result-section">
          <h4>Weekly Progression Targets</h4>
          {weekArr.length > 0 ? (
            <div className="pv-weekly-table-wrap">
              <table className="pv-weekly-table">
                <thead>
                  <tr>
                    <th>Week</th>
                    <th>Target Weight (kg)</th>
                    <th>Calories</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {weekArr.map((w, i) => {
                    const week = (Array.isArray(w) ? w[1] : w) as Record<string, unknown>;
                    const weekNum = (week.week ?? week.week_number ?? i + 1);
                    return (
                      <tr key={i}>
                        <td>Week {String(weekNum)}</td>
                        <td>{week.target_weight_kg != null ? `${Number(week.target_weight_kg).toFixed(1)} kg` : '—'}</td>
                        <td>{week.calories_kcal != null ? String(week.calories_kcal) : week.total_calories != null ? String(week.total_calories) : '—'}</td>
                        <td>{String(week.notes ?? week.phase ?? '')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            weeklyProgression && <pre className="pv-json-preview">{JSON.stringify(weeklyProgression, null, 2)}</pre>
          )}
        </div>
      </div>
    );
  }

  if (activeTab === 'safety') {
    const monitoringSchedule = (safety.monitoring_schedule ?? safety.schedule ?? []) as unknown[];
    const warningSigns = (safety.warning_signs ?? safety.alerts ?? []) as unknown[];
    const safetyNotes = (safety.notes ?? safety.instructions ?? safety.safety_notes ?? '') as string;

    return (
      <div className="pv-results">
        <div className="pv-result-section">
          <h4>Safety & Monitoring Protocol</h4>
          {monitoringSchedule.length > 0 ? (
            <div className="pv-result-list">
              {monitoringSchedule.map((s, i) => {
                const item = s as Record<string, unknown>;
                return (
                  <div key={i} className="pv-result-row">
                    <span className="pv-result-label">{String(item.test ?? item.item ?? item.name ?? s)}</span>
                    <span className="pv-result-detail">{String(item.frequency ?? item.interval ?? '')}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="pv-empty-msg">No monitoring schedule in protocol</p>
          )}
        </div>
        {warningSigns.length > 0 && (
          <div className="pv-result-section">
            <h4>Warning Signs</h4>
            <div className="pv-result-list">
              {warningSigns.map((w, i) => (
                <div key={i} className="pv-result-row pv-result-row-warn">
                  <span className="pv-result-label">⚠ {String(w)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {safetyNotes && (
          <div className="pv-result-section">
            <h4>Safety Notes</h4>
            <p style={{ color: '#374151', lineHeight: 1.7 }}>{safetyNotes}</p>
          </div>
        )}
        {monitoringSchedule.length === 0 && warningSigns.length === 0 && !safetyNotes && (
          <pre className="pv-json-preview">{JSON.stringify(safety, null, 2)}</pre>
        )}
      </div>
    );
  }

  if (activeTab === 'summary') {
    return (
      <div className="pv-results">
        <div className="pv-result-section">
          <h4>Program Overview</h4>
          <div className="pv-summary-grid">
            {[
              { label: 'Program Type', value: String(p.program_type ?? p.phase ?? programSummary.program_type ?? '—').replace(/_/g, ' ') },
              { label: 'Duration', value: `${p.duration_weeks ?? programSummary.duration_weeks ?? '—'} weeks` },
              { label: 'Phase', value: String(phase ?? '—').replace(/_/g, ' ') },
              { label: 'Calorie Target', value: macros ? `${Math.round(Number(macros.total_calories ?? 0))} kcal/day` : '—' },
              { label: 'Protein Target', value: macros ? `${Math.round(Number(macros.protein_g ?? 0))}g/day` : '—' },
              { label: 'Carb Target', value: macros ? `${Math.round(Number(macros.carb_g ?? 0))}g/day` : '—' },
              { label: 'Fat Target', value: macros ? `${Math.round(Number(macros.fat_g ?? 0))}g/day` : '—' },
              { label: 'Meals/Day', value: String(p.meal_count ?? programSummary.meal_count ?? '—') },
            ].map(({ label, value }) => (
              <div key={label} className="pv-summary-item">
                <span className="pv-summary-label">{label}</span>
                <span className="pv-summary-value">{value}</span>
              </div>
            ))}
          </div>
          {Object.keys(programSummary).length === 0 && Object.keys(p).length > 0 && (
            <details style={{ marginTop: 16 }}>
              <summary style={{ cursor: 'pointer', color: '#64748b', fontSize: 13 }}>Full protocol data</summary>
              <pre className="pv-json-preview">{JSON.stringify(p, null, 2)}</pre>
            </details>
          )}
        </div>
      </div>
    );
  }

  return null;
}
