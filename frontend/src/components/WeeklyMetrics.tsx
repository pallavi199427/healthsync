import { useMemo } from 'react';
import { PatientData } from '../types';
import { calculateDailyMetrics } from '../utils/glucoseCalculations';
import { format, parseISO, eachDayOfInterval } from 'date-fns';
import TimeInRangeBar from './TimeInRangeBar';
import './WeeklyMetrics.css';

interface WeeklyMetricsProps {
  patientData: PatientData;
  onDayClick?: (date: string) => void;
}

function WeeklyMetrics({ patientData, onDayClick }: WeeklyMetricsProps) {
  // Calculate daily metrics for each day in the range
  const dailyMetrics = useMemo(() => {
    const start = parseISO(patientData.dateRange.start);
    const end = parseISO(patientData.dateRange.end);
    const days = eachDayOfInterval({ start, end });

    return days.map(day => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);

      const dayReadings = patientData.glucoseReadings.filter(r => {
        const time = new Date(r.timestamp);
        return time >= dayStart && time <= dayEnd;
      });

      const dayMeals = patientData.meals.filter(m => {
        const time = new Date(m.timestamp);
        return time >= dayStart && time <= dayEnd;
      });

      return calculateDailyMetrics(dayReadings, dayMeals, format(day, 'yyyy-MM-dd'));
    });
  }, [patientData]);

  // Weekly totals
  const weeklyTotals = useMemo(() => {
    const totalDips = dailyMetrics.reduce((sum, day) => sum + day.glucoseDips.length, 0);
    const avgDipsPerDay = totalDips / dailyMetrics.length;

    const avgTIR = dailyMetrics.reduce((sum, day) => sum + day.timeInRange.tir, 0) / dailyMetrics.length;
    const avgTBR = dailyMetrics.reduce((sum, day) => sum + day.timeInRange.tbr, 0) / dailyMetrics.length;
    const avgTAR = dailyMetrics.reduce((sum, day) => sum + day.timeInRange.tar, 0) / dailyMetrics.length;

    const avgGlucose = dailyMetrics.reduce((sum, day) => sum + day.avgGlucose, 0) / dailyMetrics.length;

    return {
      totalDips,
      avgDipsPerDay: Math.round(avgDipsPerDay * 10) / 10,
      avgTIR: Math.round(avgTIR * 10) / 10,
      avgTBR: Math.round(avgTBR * 10) / 10,
      avgTAR: Math.round(avgTAR * 10) / 10,
      avgGlucose: Math.round(avgGlucose)
    };
  }, [dailyMetrics]);

  return (
    <div className="weekly-metrics">
      <h2>Weekly Metrics Overview</h2>

      {/* Glucose Dips Section */}
      <section className="metric-section">
        <div className="metric-section-header">
          <h3>Glucose Dips</h3>
          <div className="metric-summary">
            <span className="summary-value">{weeklyTotals.totalDips}</span>
            <span className="summary-label">total dips</span>
            <span className="summary-divider">•</span>
            <span className="summary-value">{weeklyTotals.avgDipsPerDay}</span>
            <span className="summary-label">avg/day</span>
          </div>
        </div>

        <div className="dips-grid">
          {dailyMetrics.map(day => {
            const dayDips = day.glucoseDips.filter(d => d.isDayTime).length;
            const nightDips = day.glucoseDips.filter(d => !d.isDayTime).length;
            const total = dayDips + nightDips;
            const isAlert = total > 5;
            const isWarning = total > 3 && total <= 5;

            return (
              <div
                key={day.date}
                className={`dip-day-row ${onDayClick ? 'clickable' : ''}`}
                onClick={() => onDayClick?.(day.date)}
              >
                <div className="day-label">{format(parseISO(day.date), 'EEE')}</div>
                <div className="dip-bars">
                  <div className="dip-bar day" style={{ width: `${Math.min(dayDips * 20, 100)}%` }}>
                    <span className="dip-count">({dayDips})</span>
                  </div>
                  <div className="dip-bar night" style={{ width: `${Math.min(nightDips * 20, 100)}%` }}>
                    <span className="dip-count">({nightDips})</span>
                  </div>
                </div>
                <div className="dip-total">
                  [{total}]
                  {isAlert && <span className="alert-icon">🚨</span>}
                  {isWarning && <span className="warning-icon">⚠️</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Time in Range Section */}
      <section className="metric-section">
        <div className="metric-section-header">
          <h3>Time in Range</h3>
          <div className="metric-summary">
            <span className="tir-badge optimal">{weeklyTotals.avgTIR}%</span>
            <span className="summary-label">TIR</span>
            <span className="summary-divider">•</span>
            <span className="tir-badge low">{weeklyTotals.avgTBR}%</span>
            <span className="summary-label">TBR</span>
            <span className="summary-divider">•</span>
            <span className="tir-badge high">{weeklyTotals.avgTAR}%</span>
            <span className="summary-label">TAR</span>
          </div>
        </div>

        <div className="tir-grid">
          {dailyMetrics.map(day => (
            <div
              key={day.date}
              className={`tir-day-row ${onDayClick ? 'clickable' : ''}`}
              onClick={() => onDayClick?.(day.date)}
            >
              <div className="day-label">{format(parseISO(day.date), 'EEE')}</div>
              <TimeInRangeBar
                tbr={day.timeInRange.tbr}
                tir={day.timeInRange.tir}
                tar={day.timeInRange.tar}
              />
              <div className="tir-status">
                {day.timeInRange.tir >= 70 ? '✓' : '⚠️'}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Average Glucose Section */}
      <section className="metric-section">
        <div className="metric-section-header">
          <h3>Average Glucose</h3>
          <div className="metric-summary">
            <span className="summary-value">{weeklyTotals.avgGlucose}</span>
            <span className="summary-label">mg/dL</span>
          </div>
        </div>

        <div className="avg-glucose-grid">
          {dailyMetrics.map(day => (
            <div
              key={day.date}
              className={`avg-glucose-row ${onDayClick ? 'clickable' : ''}`}
              onClick={() => onDayClick?.(day.date)}
            >
              <div className="day-label">{format(parseISO(day.date), 'EEE')}</div>
              <div className="glucose-bar-container">
                <div
                  className="glucose-bar"
                  style={{
                    width: `${Math.min((day.avgGlucose / 200) * 100, 100)}%`,
                    backgroundColor: day.avgGlucose < 154 ? 'var(--health-optimal)' : 'var(--health-warning)'
                  }}
                >
                  <span className="glucose-value">{day.avgGlucose} mg/dL</span>
                </div>
              </div>
              <div className="glucose-range">
                {day.minGlucose}-{day.maxGlucose}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default WeeklyMetrics;
