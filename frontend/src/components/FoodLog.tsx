import { useState, useEffect, useRef } from 'react';
import { Patient, DashboardConfig } from '../types';
import { MealsResponse } from '../types/foodLog';
import { fetchNutritionMeals } from '../services/realApi';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import { transformMealsResponse, formatDateForApi, formatDateForDisplay, getMacroPercentages } from '../services/foodLogService';
import { fetchFoodIQ } from '../services/healthMetricsApi';
import './FoodLog.css';

interface FoodLogProps {
  patient: Patient;
  config: DashboardConfig;
  onBack: () => void;
}
interface EnergyMetrics { currentIntake: number; currentBurn: number; currentDeficit: number; projectedIntake: number; projectedBurn: number; projectedDeficit: number; }
interface MacroInfo { current: number; goal: number; target: number; }
interface Macros { protein: MacroInfo; carbs: MacroInfo; fats: MacroInfo; }
interface DailyMetricsResponse { date: string; date_yyyymmdd: number; metrics: { energy?: { todayMetrics: EnergyMetrics; macros: Macros; }; }; }

// ── SVG icons ─────────────────────────────────────────────
const IcoBack = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>;
const IcoFlame = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>;
const IcoZap  = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>;
const IcoScale= () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>;
const IcoZoom   = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>;
const IcoInfo   = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>;
const IcoClock  = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;

const MEAL_PERIOD_COLORS: Record<string, string> = {
  breakfast: '#F59E0B', lunch: '#10B981', dinner: '#6366F1', snack: '#F43F5E', default: '#64748B'
};
const getMealColor = (period: string) => MEAL_PERIOD_COLORS[period.toLowerCase()] || MEAL_PERIOD_COLORS.default;

function MacroRing({ pct, color }: { pct: number; color: string }) {
  const r = 16, c = 2 * Math.PI * r;
  return (
    <svg width="40" height="40" viewBox="0 0 40 40">
      <circle cx="20" cy="20" r={r} fill="none" stroke="#E2E8F0" strokeWidth="3"/>
      <circle cx="20" cy="20" r={r} fill="none" stroke={color} strokeWidth="3"
        strokeDasharray={`${(pct / 100) * c} ${c}`} strokeDashoffset={c / 4} strokeLinecap="round"
        style={{ transition: 'stroke-dasharray 0.6s ease' }}/>
    </svg>
  );
}

function FoodLog({ patient, config, onBack }: FoodLogProps) {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [mealsData, setMealsData] = useState<MealsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [modalImageUrl, setModalImageUrl] = useState<string>('');
  const [energyMetrics, setEnergyMetrics] = useState<EnergyMetrics | null>(null);
  const [macros, setMacros] = useState<Macros | null>(null);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const datePickerRef = useRef<HTMLDivElement>(null);
  const [weekDates, setWeekDates] = useState<Date[]>([]);
  const [datesWithData, setDatesWithData] = useState<Set<string>>(new Set());

  // Food IQ State
  const [viewMode, setViewMode] = useState<'timeline' | 'insights'>('timeline');
  const [foodIQData, setFoodIQData] = useState<any[]>([]);
  const [loadingFoodIQ, setLoadingFoodIQ] = useState(false);
  const [selectedFoodIQ, setSelectedFoodIQ] = useState<any>(null);

  // Get Monday of a given date's calendar week
  const getMondayOf = (d: Date): Date => {
    const dt = new Date(d); dt.setHours(0, 0, 0, 0);
    const day = dt.getDay(); // 0=Sun
    const diff = day === 0 ? -6 : 1 - day;
    dt.setDate(dt.getDate() + diff);
    return dt;
  };

  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOf(new Date()));

  useEffect(() => { loadMeals(); loadEnergyMetrics(); }, [selectedDate, patient.id]);

  // When selectedDate moves to a different calendar week, sync the strip
  useEffect(() => {
    const monday = getMondayOf(selectedDate);
    if (monday.toDateString() !== weekStart.toDateString()) {
      setWeekStart(monday);
    }
  }, [selectedDate]);

  // Reload week data whenever the week window changes
  useEffect(() => { loadWeekData(); }, [weekStart, patient.id]);
  useEffect(() => {
    if (mealsData && mealsData.meals.length > 0 && !selectedMealId) {
      setSelectedMealId(mealsData.meals[0].mealId);
    }
  }, [mealsData]);

  const loadMeals = async () => {
    try {
      setLoading(true); setError(null);
      const apiResponse = await fetchNutritionMeals(patient.id, formatDateForApi(selectedDate), config.authToken);
      setMealsData(transformMealsResponse(apiResponse));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load meals');
    } finally { setLoading(false); }
  };

  const loadEnergyMetrics = async () => {
    try {
      const y = selectedDate.getFullYear(), m = String(selectedDate.getMonth()+1).padStart(2,'0'), d = String(selectedDate.getDate()).padStart(2,'0');
      const data = await apiFetch<DailyMetricsResponse[]>(apiUrl(API_CONFIG.BACKEND_API_URL, `/health/metrics/daily?user_id=${patient.id}&days=${y}${m}${d}&latest_only=true`));
      if (data?.length > 0 && data[0].metrics?.energy) {
        setEnergyMetrics(data[0].metrics.energy.todayMetrics);
        setMacros(data[0].metrics.energy.macros);
      } else { setEnergyMetrics(null); setMacros(null); }
    } catch { setEnergyMetrics(null); }
  };

  const loadWeekData = async () => {
    // Build Mon–Sun from weekStart
    const days: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); days.push(d);
    }
    setWeekDates(days);

    // Fetch all 7 days in parallel — just need to know if any meals exist
    const results = await Promise.allSettled(
      days.map(d => {
        const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
        const dateNum = parseInt(`${y}${m}${day}`);
        return apiFetch<MealsResponse>(apiUrl(API_CONFIG.BACKEND_API_URL, `/nutrition/meals?user_id=${patient.id}&date=${dateNum}`));
      })
    );

    const withData = new Set<string>();
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled' && res.value?.meals?.length > 0) {
        withData.add(days[idx].toDateString());
      }
    });
    setDatesWithData(withData);
  };

  const loadFoodIQ = async () => {
    if (foodIQData.length > 0) return; // Prevent refetching unnecessarily
    try {
      setLoadingFoodIQ(true);
      const res = await fetchFoodIQ({ userId: patient.id });
      setFoodIQData(res.items || []);
      if (res.items && res.items.length > 0) {
        setSelectedFoodIQ(res.items[0]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingFoodIQ(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'insights') {
      loadFoodIQ();
    }
  }, [viewMode, patient.id]);

  const todayDate = new Date(); todayDate.setHours(0, 0, 0, 0);
  const isToday = selectedDate.toDateString() === todayDate.toDateString();

  const handleToday = () => { setSelectedDate(todayDate); setSelectedMealId(null); setIsDatePickerOpen(false); };
  const handlePrevWeek = () => { const d = new Date(weekStart); d.setDate(d.getDate() - 7); setWeekStart(d); };
  const handleNextWeek = () => {
    const d = new Date(weekStart); d.setDate(d.getDate() + 7);
    if (d <= todayDate) setWeekStart(d);
  };
  const isCurrentWeek = weekStart.toDateString() === getMondayOf(todayDate).toDateString();
  const handleDatePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.value) return;
    const [y, m, day] = e.target.value.split('-').map(Number);
    const d = new Date(y, m - 1, day);
    setSelectedDate(d);
    setSelectedMealId(null);
    setIsDatePickerOpen(false);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (datePickerRef.current && !datePickerRef.current.contains(e.target as Node)) {
        setIsDatePickerOpen(false);
      }
    };
    if (isDatePickerOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDatePickerOpen]);

  const dateToInputValue = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  useEffect(() => {
    const fn = (e: KeyboardEvent) => { if (e.key === 'Escape' && isImageModalOpen) setIsImageModalOpen(false); };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [isImageModalOpen]);

  const getConfidenceClass = (l: string) => ({ High: 'fl-conf--high', Medium: 'fl-conf--med', Low: 'fl-conf--low' }[l] ?? '');

  const FALLBACK_IMG = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTIwIiBoZWlnaHQ9IjEyMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTIwIiBoZWlnaHQ9IjEyMCIgZmlsbD0iI0YxRjVGOSIvPjx0ZXh0IHg9IjUwJSIgeT0iNTAlIiBmb250LWZhbWlseT0ic2Fucy1zZXJpZiIgZm9udC1zaXplPSIzNiIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPvCfjaU8L3RleHQ+PC9zdmc+';

  /* ── Loading state ── */
  if (loading) return (
    <div className="fl-page">
      <div className="fl-hero">
        <button className="fl-back" onClick={onBack}><IcoBack/> Back</button>
        <div className="fl-hero-title"><h1>Food Log</h1></div>
      </div>
      <div className="fl-loading"><div className="fl-spinner"/><span>Loading meals…</span></div>
    </div>
  );

  /* ── Error state ── */
  if (error) return (
    <div className="fl-page">
      <div className="fl-hero">
        <button className="fl-back" onClick={onBack}><IcoBack/> Back</button>
        <div className="fl-hero-title"><h1>Food Log</h1></div>
      </div>
      <div className="fl-error-banner">
        <IcoInfo/> {error}
        <button className="fl-retry" onClick={loadMeals}>Retry</button>
      </div>
    </div>
  );

  const selectedMeal = mealsData?.meals.find(m => m.mealId === selectedMealId);
  const macroPercents = selectedMeal
    ? getMacroPercentages(selectedMeal.nutrients.calories, selectedMeal.nutrients.proteinG, selectedMeal.nutrients.carbsG, selectedMeal.nutrients.fatG)
    : null;

  return (
    <div className="fl-page">

      {/* ── Hero Header ── */}
      <div className="fl-hero">
        <button className="fl-back" onClick={onBack}><IcoBack/> Back to Patient</button>
        <div className="fl-hero-title">
          <h1>Food Log</h1>
        </div>
        <div className="fl-date-nav" ref={datePickerRef}>
          {!isToday && (
            <button className="fl-today-btn" onClick={handleToday} title="Jump to today">Today</button>
          )}
          <button className="fl-week-arrow" onClick={handlePrevWeek} title="Previous week"><IcoBack/></button>
          {weekDates.length === 7 && weekDates.map(d => {
            const isSelected = d.toDateString() === selectedDate.toDateString();
            const isTodayDay = d.toDateString() === todayDate.toDateString();
            const hasData = datesWithData.has(d.toDateString());
            const isFuture = d > todayDate;
            return (
              <button
                key={d.toDateString()}
                className={`fl-week-day${isSelected ? ' fl-week-day--selected' : ''}${isTodayDay ? ' fl-week-day--today' : ''}${isFuture ? ' fl-week-day--future' : ''}`}
                onClick={() => { if (!isFuture) { setSelectedDate(d); setSelectedMealId(null); } }}
                disabled={isFuture}
              >
                <span className="fl-week-dow">{d.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                <span className="fl-week-num">{d.getDate()}</span>
                <span className={`fl-week-dot${hasData ? ' fl-week-dot--filled' : ''}`}/>
              </button>
            );
          })}
          <button
            className={`fl-week-arrow fl-week-arrow--next${isCurrentWeek ? ' fl-week-arrow--disabled' : ''}`}
            onClick={handleNextWeek}
            disabled={isCurrentWeek}
            title={isCurrentWeek ? 'Current week' : 'Next week'}
          >
            <IcoBack/>
          </button>
          <button className="fl-date-label" onClick={() => setIsDatePickerOpen(p => !p)} title="Pick a date">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{opacity:0.6}}><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </button>
          {isDatePickerOpen && (
            <div className="fl-datepicker-popover">
              <div className="fl-datepicker-label">Jump to date</div>
              <input
                type="date"
                className="fl-datepicker-input"
                value={dateToInputValue(selectedDate)}
                max={dateToInputValue(new Date())}
                onChange={handleDatePick}
                autoFocus
              />
            </div>
          )}
        </div>
      </div>

      {/* ── Energy + Macro Banner ── */}
      {energyMetrics && (
        <div className="fl-metrics-band">
          <div className="fl-energy-row">
            <div className="fl-energy-card fl-energy-card--intake">
              <div className="fl-energy-icon"><IcoFlame/></div>
              <div>
                <div className="fl-energy-val">{Math.round(energyMetrics.currentIntake)} <span>kcal</span></div>
                <div className="fl-energy-lbl">Intake</div>
              </div>
            </div>
            <div className="fl-energy-divider"/>
            <div className="fl-energy-card fl-energy-card--burn">
              <div className="fl-energy-icon"><IcoZap/></div>
              <div>
                <div className="fl-energy-val">{Math.round(energyMetrics.currentBurn)} <span>kcal</span></div>
                <div className="fl-energy-lbl">Burn</div>
              </div>
            </div>
            <div className="fl-energy-divider"/>
            <div className="fl-energy-card fl-energy-card--deficit">
              <div className="fl-energy-icon"><IcoScale/></div>
              <div>
                <div className="fl-energy-val">
                  {energyMetrics.currentDeficit > 0 ? '+' : ''}{Math.round(energyMetrics.currentDeficit)} <span>kcal</span>
                </div>
                <div className="fl-energy-lbl">Deficit</div>
              </div>
            </div>
          </div>

          {macros && (
            <div className="fl-macro-row">
              {[
                { key: 'protein', label: 'Protein', color: '#6366F1', val: macros.protein },
                { key: 'carbs',   label: 'Carbs',   color: '#F59E0B', val: macros.carbs },
                { key: 'fats',    label: 'Fats',    color: '#10B981', val: macros.fats },
              ].map(({ key, label, color, val }) => {
                const pct = Math.min((val.current / val.goal) * 100, 100);
                return (
                  <div key={key} className="fl-macro-track">
                    <div className="fl-macro-track-head">
                      <span className="fl-macro-name">{label}</span>
                      <span className="fl-macro-nums">{Math.round(val.current)}g <span>/ {Math.round(val.goal)}g</span></span>
                    </div>
                    <div className="fl-macro-bar">
                      <div className="fl-macro-fill" style={{ width: `${pct}%`, background: color }}/>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Main Content ── */}
      <div className="fl-body">

        {/* Left Sidebar */}
        <div className="fl-sidebar">
          
          <div className="fl-view-toggle">
            <button className={`fl-vt-btn ${viewMode === 'timeline' ? 'fl-vt-active' : ''}`} onClick={() => setViewMode('timeline')}>Daily Timeline</button>
            <button className={`fl-vt-btn ${viewMode === 'insights' ? 'fl-vt-active' : ''}`} onClick={() => setViewMode('insights')}>Food IQ Insights</button>
          </div>

          {viewMode === 'timeline' ? (
            <>
              {/* Daily Summary */}
              {mealsData && mealsData.meals.length > 0 && (
                <div className="fl-daily-card">
                  <div className="fl-card-head">
                    <span className="fl-card-title">Daily Summary</span>
                    <span className="fl-card-date">{formatDateForDisplay(selectedDate)}</span>
                  </div>
              <div className="fl-daily-grid">
                <div className="fl-daily-stat fl-daily-stat--cal">
                  <div className="fl-daily-val">{mealsData.dailySummary.totalCalories}</div>
                  <div className="fl-daily-lbl">Calories</div>
                </div>
                <div className="fl-daily-stat">
                  <div className="fl-daily-val fl-daily-val--protein">{mealsData.dailySummary.totalProtein}g</div>
                  <div className="fl-daily-lbl">Protein</div>
                </div>
                <div className="fl-daily-stat">
                  <div className="fl-daily-val fl-daily-val--carbs">{mealsData.dailySummary.totalCarbs}g</div>
                  <div className="fl-daily-lbl">Carbs</div>
                </div>
                <div className="fl-daily-stat">
                  <div className="fl-daily-val fl-daily-val--fat">{mealsData.dailySummary.totalFat}g</div>
                  <div className="fl-daily-lbl">Fat</div>
                </div>
                <div className="fl-daily-stat">
                  <div className="fl-daily-val fl-daily-val--fiber">{mealsData.dailySummary.totalFiber}g</div>
                  <div className="fl-daily-lbl">Fiber</div>
                </div>
              </div>
              {/* Macro distribution bar */}
              <div className="fl-dist-bar">
                <div className="fl-dist-seg" style={{ width: `${mealsData.dailySummary.proteinPercent}%`, background: '#6366F1' }} title={`Protein ${mealsData.dailySummary.proteinPercent}%`}/>
                <div className="fl-dist-seg" style={{ width: `${mealsData.dailySummary.carbsPercent}%`,   background: '#F59E0B' }} title={`Carbs ${mealsData.dailySummary.carbsPercent}%`}/>
                <div className="fl-dist-seg" style={{ width: `${mealsData.dailySummary.fatPercent}%`,     background: '#10B981' }} title={`Fat ${mealsData.dailySummary.fatPercent}%`}/>
              </div>
              <div className="fl-dist-legend">
                <span><i style={{ background:'#6366F1' }}/>P {mealsData.dailySummary.proteinPercent}%</span>
                <span><i style={{ background:'#F59E0B' }}/>C {mealsData.dailySummary.carbsPercent}%</span>
                <span><i style={{ background:'#10B981' }}/>F {mealsData.dailySummary.fatPercent}%</span>
              </div>
            </div>
          )}

          {/* Meals Timeline */}
          <div className="fl-timeline-card">
            <div className="fl-card-head"><span className="fl-card-title">Meals Timeline</span></div>
            {!mealsData || mealsData.meals.length === 0 ? (
              <div className="fl-empty-compact">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>
                <p>No meals logged today</p>
              </div>
            ) : (
              <div className="fl-meal-list">
                {mealsData.meals.map(meal => {
                  const isSelected = meal.mealId === selectedMealId;
                  const color = getMealColor(meal.mealPeriod);
                  return (
                    <div key={meal.mealId} className={`fl-meal-row${isSelected ? ' fl-meal-row--active' : ''}`} onClick={() => setSelectedMealId(meal.mealId)}>
                      <div className="fl-meal-thumb">
                        <img src={meal.imageUrl} alt={meal.mealPeriod} onError={e => { (e.target as HTMLImageElement).src = FALLBACK_IMG; }}/>
                        {!meal.isProcessed && <div className="fl-thumb-overlay">…</div>}
                      </div>
                      <div className="fl-meal-meta">
                        <span className="fl-meal-period" style={{ color }}>{meal.mealPeriod}</span>
                        <span className="fl-meal-time"><IcoClock/>{meal.timeFormatted}</span>
                        <span className="fl-meal-cal" style={{ color }}>{meal.nutrients.calories} kcal</span>
                      </div>
                      {isSelected && <div className="fl-meal-indicator" style={{ background: color }}/>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          </>
          ) : (
            <div className="fl-foodiq-list">
              <div className="fl-card-head" style={{ marginBottom: '12px' }}>
                <span className="fl-card-title">Glucose Spikes (30d)</span>
              </div>
              {loadingFoodIQ ? (
                <div className="fl-loading-sm"><div className="fl-spinner"/></div>
              ) : foodIQData.length === 0 ? (
                <div className="fl-empty-compact">No foods analyzed yet.</div>
              ) : (
                foodIQData.map((item, idx) => {
                  const isSafe = item.safetyScore === 'Excellent' || item.safetyScore === 'Good';
                  const color = isSafe ? '#10B981' : item.safetyScore === 'Poor' ? '#EF4444' : '#F59E0B';
                  return (
                    <div 
                      key={idx} 
                      className={`fl-meal-row ${selectedFoodIQ?.foodName === item.foodName ? 'fl-meal-row--active' : ''}`}
                      onClick={() => setSelectedFoodIQ(item)}
                    >
                      <div className="fl-meal-meta" style={{ flex: 1 }}>
                        <span className="fl-meal-period" style={{ color: '#0F172A', fontSize: '14px', fontWeight: 600 }}>{item.foodName}</span>
                        <span className="fl-meal-time">{item.occurrences} occurrence{item.occurrences !== 1 ? 's' : ''}</span>
                      </div>
                      <div className="fl-meal-cal" style={{ color }}>+{item.avgSpike} mg/dL</div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right Detail Panel */}
        {viewMode === 'timeline' && (
        <div className="fl-detail">
          {selectedMeal ? (
            <>
              {/* Detail header */}
              <div className="fl-detail-header">
                <div className="fl-detail-left">
                  <div className="fl-meal-badge" style={{ background: `${getMealColor(selectedMeal.mealPeriod)}1A`, color: getMealColor(selectedMeal.mealPeriod), border: `1.5px solid ${getMealColor(selectedMeal.mealPeriod)}40` }}>
                    {selectedMeal.mealPeriod}
                  </div>
                  <span className="fl-detail-time"><IcoClock/>{selectedMeal.timeFormatted}</span>
                </div>
                <div className="fl-cal-badge">
                  <span className="fl-cal-num">{selectedMeal.nutrients.calories}</span>
                  <span className="fl-cal-unit">kcal</span>
                </div>
              </div>

              {/* Two-column: image+macros left, food items right */}
              <div className="fl-detail-content-row">

                {/* Left col: image + macro rings */}
                <div className="fl-detail-left-col">
                  <div className="fl-img-wrap">
                    <img src={selectedMeal.imageUrl} alt={selectedMeal.mealPeriod} className="fl-detail-img"
                      onError={e => { (e.target as HTMLImageElement).src = FALLBACK_IMG; }}/>
                    <button className="fl-zoom-btn" onClick={() => { setModalImageUrl(selectedMeal.imageUrl); setIsImageModalOpen(true); }} title="Enlarge">
                      <IcoZoom/>
                    </button>
                  </div>

                  {/* Macros ring + bar */}
                  <div className="fl-macros-row">
                    {[
                      { label: 'Protein', val: selectedMeal.nutrients.proteinG, pct: macroPercents?.proteinPercent ?? 0, color: '#6366F1' },
                      { label: 'Carbs',   val: selectedMeal.nutrients.carbsG,   pct: macroPercents?.carbsPercent   ?? 0, color: '#F59E0B' },
                      { label: 'Fat',     val: selectedMeal.nutrients.fatG,      pct: macroPercents?.fatPercent     ?? 0, color: '#10B981' },
                      { label: 'Fiber',   val: selectedMeal.nutrients.fiberG,    pct: 0,                                 color: '#94A3B8' },
                    ].map(m => (
                      <div key={m.label} className="fl-macro-card">
                        <MacroRing pct={m.pct} color={m.color}/>
                        <div className="fl-macro-card-label">{m.label}</div>
                        <div className="fl-macro-card-val" style={{ color: m.color }}>{m.val}g</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right col: food items (full height, scrollable) */}
                <div className="fl-detail-right-col">
                  <div className="fl-items-section fl-items-section--tall">
                    <div className="fl-items-head">
                      <span className="fl-items-title">Detected Food Items</span>
                      <span className="fl-items-count">{selectedMeal.foodItems.length} item{selectedMeal.foodItems.length !== 1 ? 's' : ''}</span>
                    </div>
                    {!selectedMeal.isProcessed ? (
                      <div className="fl-processing">
                        <div className="fl-processing-dot"/><span>AI analysis in progress…</span>
                      </div>
                    ) : selectedMeal.foodItems.length === 0 ? (
                      <div className="fl-no-items">
                        <IcoInfo/>
                        <span>No food items identified for this meal</span>
                      </div>
                    ) : (
                      <div className="fl-items-list">
                        {selectedMeal.foodItems.map((item, idx) => (
                          <div key={idx} className="fl-item-card">
                            <div className="fl-item-top">
                              <span className="fl-item-name">{item.name}</span>
                              <span className={`fl-conf ${getConfidenceClass(item.confidenceLevel)}`}>{item.confidenceLevel}</span>
                            </div>
                            <div className="fl-item-stats">
                              <div className="fl-item-stat">
                                <span>Calories</span>
                                <strong>{item.estimatedCalories} kcal</strong>
                              </div>
                              <div className="fl-item-stat">
                                <span>Weight</span>
                                <strong>{item.estimatedGrams}g</strong>
                              </div>
                              <div className="fl-item-stat">
                                <span>Portion</span>
                                <strong>{item.countOrServings}</strong>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

              </div>
            </>
          ) : (
            <div className="fl-placeholder">
              <div className="fl-ph-icon">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>
              </div>
              <h3>Select a meal</h3>
              <p>Click a meal from the timeline to view its nutritional breakdown and AI-detected food items.</p>
            </div>
          )}
        </div>
        )}
        
        {viewMode === 'insights' && (
          <div className="fl-detail">
            {selectedFoodIQ ? (
              <div className="fl-foodiq-detail">
                <div className="fl-detail-header" style={{ borderBottom: 'none' }}>
                  <div className="fl-detail-left">
                    <h2 style={{ fontSize: '24px', fontWeight: 700, margin: 0, color: '#0F172A' }}>{selectedFoodIQ.foodName}</h2>
                  </div>
                  <div className="fl-cal-badge" style={{ background: selectedFoodIQ.avgSpike > 40 ? '#FEE2E2' : '#D1FAE5', color: selectedFoodIQ.avgSpike > 40 ? '#EF4444' : '#10B981', border: 'none' }}>
                    <span className="fl-cal-num" style={{ fontSize: '18px' }}>+{selectedFoodIQ.avgSpike}</span>
                    <span className="fl-cal-unit" style={{ fontSize: '11px', alignSelf: 'flex-end', marginLeft: '2px', paddingBottom: '2px' }}>mg/dL avg spike</span>
                  </div>
                </div>
                
                <div className="fl-foodiq-stats-grid">
                  <div className="fl-fiq-statcard">
                    <div className="fl-fiq-label">Safety Rating</div>
                    <div className="fl-fiq-val" style={{ color: selectedFoodIQ.safetyScore === 'Poor' ? '#EF4444' : selectedFoodIQ.safetyScore === 'Excellent' ? '#10B981' : '#F59E0B' }}>
                      {selectedFoodIQ.safetyScore}
                    </div>
                  </div>
                  <div className="fl-fiq-statcard">
                    <div className="fl-fiq-label">Average Peak</div>
                    <div className="fl-fiq-val">{selectedFoodIQ.avgPeakValue} <span>mg/dL</span></div>
                  </div>
                  <div className="fl-fiq-statcard">
                    <div className="fl-fiq-label">Frequency</div>
                    <div className="fl-fiq-val">{selectedFoodIQ.occurrences} <span>meals</span></div>
                  </div>
                </div>

                <div className="fl-items-section fl-items-section--tall" style={{ marginTop: '24px' }}>
                  <div className="fl-items-head">
                    <span className="fl-items-title">Clinical Interpretation</span>
                  </div>
                  <div className="fl-fiq-insight-text">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6366F1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '2px' }}><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                    <p>
                      Based on {selectedFoodIQ.occurrences} logged instances, consuming <strong>{selectedFoodIQ.foodName}</strong> leads to a {selectedFoodIQ.safetyScore.toLowerCase()} glycemic response, peaking at {selectedFoodIQ.avgPeakValue} mg/dL on average. 
                      {selectedFoodIQ.avgSpike > 40 ? " Consider reducing portion sizes, changing the time of day, or pairing with proteins/fats to blunt the spike." : " This food appears to be well tolerated by the patient and can remain in their standard diet."}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
               <div className="fl-placeholder">
                  <div className="fl-ph-icon">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                  </div>
                  <h3>Select a food</h3>
                  <p>Choose an item from the Food IQ list to see its average glycemic impact.</p>
               </div>
            )}
          </div>
        )}
      </div>

      {/* Image Modal */}
      {isImageModalOpen && (
        <div className="fl-modal-overlay" onClick={() => setIsImageModalOpen(false)}>
          <div className="fl-modal-box" onClick={e => e.stopPropagation()}>
            <button className="fl-modal-close" onClick={() => setIsImageModalOpen(false)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
            <img src={modalImageUrl} alt="Enlarged meal" className="fl-modal-img" onError={e => { (e.target as HTMLImageElement).src = FALLBACK_IMG; }}/>
          </div>
        </div>
      )}
    </div>
  );
}

export default FoodLog;
