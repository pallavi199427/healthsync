import { useState, useMemo } from 'react';
import { PatientData } from '../types';
import { calculateDailyMetrics, GlucoseDip, MEAL_SPIKE_THRESHOLDS } from '../utils/glucoseCalculations';
import { parseISO, format } from 'date-fns';
import GlucoseCurve from './GlucoseCurve';
import TimeInRangeBar from './TimeInRangeBar';
import './DailyView.css';

interface DailyViewProps {
  date: string;
  patientData: PatientData;
  onBack: () => void;
}

interface EventDetail {
  type: 'dip' | 'tar';
  data: GlucoseDip | any;
}

function DailyView({ date, patientData, onBack }: DailyViewProps) {
  const [expandedEvent, setExpandedEvent] = useState<EventDetail | null>(null);

  // Filter data for this specific day
  const dayData = useMemo(() => {
    const day = parseISO(date);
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

    const dayActivities = patientData.activities.filter(a => {
      const time = new Date(a.timestamp);
      return time >= dayStart && time <= dayEnd;
    });

    const dayVitals = patientData.vitals.filter(v => {
      const time = new Date(v.timestamp);
      return time >= dayStart && time <= dayEnd;
    });

    const metrics = calculateDailyMetrics(dayReadings, dayMeals, date);

    return {
      readings: dayReadings,
      meals: dayMeals,
      activities: dayActivities,
      vitals: dayVitals,
      metrics
    };
  }, [date, patientData]);

  const handleDipClick = (dip: GlucoseDip) => {
    setExpandedEvent({ type: 'dip', data: dip });
  };

  const formatTime = (timestamp: string) => {
    return format(parseISO(timestamp), 'h:mm a');
  };

  const formatDuration = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    if (hours > 0) {
      return `${hours}h ${mins}min`;
    }
    return `${mins} min`;
  };

  return (
    <div className="daily-view">
      {/* Header */}
      <div className="daily-header">
        <button className="back-button" onClick={onBack}>
          ← Back to Weekly View
        </button>
        <h2>{format(parseISO(date), 'EEEE, MMM d, yyyy')}</h2>
      </div>

      {/* Summary Cards */}
      <div className="daily-summary">
        <div className="summary-card">
          <div className="summary-label">Glucose Dips</div>
          <div className="summary-value">
            {dayData.metrics.glucoseDips.length}
            <span className="summary-unit">total</span>
          </div>
          <div className="summary-breakdown">
            {dayData.metrics.glucoseDips.filter(d => d.isDayTime).length} day •{' '}
            {dayData.metrics.glucoseDips.filter(d => !d.isDayTime).length} night
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-label">Avg Glucose</div>
          <div className="summary-value">
            {dayData.metrics.avgGlucose}
            <span className="summary-unit">mg/dL</span>
          </div>
          <div className="summary-breakdown">
            Range: {dayData.metrics.minGlucose}-{dayData.metrics.maxGlucose}
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-label">Std Deviation</div>
          <div className="summary-value">
            {dayData.metrics.stdDev}
            <span className="summary-unit">mg/dL</span>
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-label">NAUC</div>
          <div className="summary-value">
            {dayData.metrics.nauc}
            <span className="summary-unit">mg·h/dL</span>
          </div>
        </div>
      </div>

      {/* 24-Hour Glucose Curve */}
      <div className="glucose-curve-section">
        <h3>24-Hour Glucose Curve</h3>
        <GlucoseCurve
          readings={dayData.readings}
          dips={dayData.metrics.glucoseDips}
          height={350}
          showThresholds={true}
          onDipClick={handleDipClick}
          selectedDate={date}
          use24HourRange={true}
        />
      </div>

      {/* Time in Range Detail */}
      <div className="tir-detail-section">
        <h3>Time in Range Detail</h3>
        <div className="tir-detail-grid">
          <div className="tir-detail-item">
            <div className="tir-detail-header">
              <span className="tir-detail-label">TBR (Below 70)</span>
              <span className="tir-detail-percent">{dayData.metrics.timeInRange.tbr}%</span>
            </div>
            <div className="tir-detail-info">
              {dayData.metrics.timeInRange.tbrHours} hours •{' '}
              {dayData.metrics.timeInRange.tbrEpisodes} episodes
            </div>
          </div>

          <div className="tir-detail-item">
            <div className="tir-detail-header">
              <span className="tir-detail-label">TIR (70-180)</span>
              <span className="tir-detail-percent optimal">{dayData.metrics.timeInRange.tir}%</span>
            </div>
            <div className="tir-detail-info">
              {dayData.metrics.timeInRange.tirHours} hours • Majority
            </div>
          </div>

          <div className="tir-detail-item">
            <div className="tir-detail-header">
              <span className="tir-detail-label">TAR (Above 180)</span>
              <span className="tir-detail-percent">{dayData.metrics.timeInRange.tar}%</span>
            </div>
            <div className="tir-detail-info">
              {dayData.metrics.timeInRange.tarHours} hours •{' '}
              {dayData.metrics.timeInRange.tarEpisodes} episodes
            </div>
          </div>
        </div>

        <div className="tir-bar-container">
          <TimeInRangeBar
            tbr={dayData.metrics.timeInRange.tbr}
            tir={dayData.metrics.timeInRange.tir}
            tar={dayData.metrics.timeInRange.tar}
            showPercentages={true}
          />
        </div>
      </div>

      {/* Hourly Breakdown */}
      <div className="hourly-section">
        <h3>Hourly Averages</h3>
        <div className="hourly-grid">
          {dayData.metrics.hourlyAvg.map(({ hour, avg }) => (
            <div key={hour} className="hourly-item">
              <div className="hourly-time">
                {hour === 0 ? '12 AM' : hour === 12 ? '12 PM' : hour < 12 ? `${hour} AM` : `${hour - 12} PM`}
              </div>
              <div
                className="hourly-bar"
                style={{
                  height: `${Math.min((avg / 250) * 100, 100)}%`,
                  backgroundColor:
                    avg < 70
                      ? 'var(--glucose-low)'
                      : avg > 180
                      ? 'var(--glucose-high)'
                      : 'var(--glucose-normal)'
                }}
              >
                <span className="hourly-value">{avg}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Meal Spikes */}
      {dayData.metrics.mealSpikes.length > 0 && (
        <div className="meal-spikes-section">
          <h3>Meal Analysis</h3>
          <div className="meal-spikes-grid">
            {dayData.metrics.mealSpikes.map((spike, idx) => (
              <div key={idx} className="meal-spike-card">
                <div className="meal-header">
                  <span className="meal-name">{spike.mealName}</span>
                  <span className="meal-time">{formatTime(spike.mealTime)}</span>
                </div>
                <div className="meal-spike-info">
                  <div className="spike-line">
                    Pre-meal: {spike.preGlucose} → Peak: {spike.peakGlucose} ({formatTime(spike.peakTime)})
                  </div>
                  <div className={`spike-value ${spike.spike >= MEAL_SPIKE_THRESHOLDS.WARNING_THRESHOLD ? 'warning' : ''}`}>
                    Spike: +{spike.spike} mg/dL {spike.spike >= MEAL_SPIKE_THRESHOLDS.WARNING_THRESHOLD && '⚠️'}
                  </div>
                  {spike.carbs && <div className="spike-carbs">Carbs: {spike.carbs}g</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Show message when no significant spikes but meals exist */}
      {dayData.metrics.mealSpikes.length === 0 && dayData.meals?.length > 0 && (
        <div className="meal-spikes-section">
          <h3>Meal Analysis</h3>
          <div className="no-spikes-message">
            <p>No significant meal spikes detected (all spikes &lt; 70 mg/dL)</p>
            <p className="secondary-text">This indicates good glucose control after meals.</p>
          </div>
        </div>
      )}

      {/* Expanded Event Detail */}
      {expandedEvent && expandedEvent.type === 'dip' && (
        <div className="event-detail-panel">
          <div className="event-detail-header">
            <h3>Dip Event: {formatTime(expandedEvent.data.nadirTime)}</h3>
            <button className="close-button" onClick={() => setExpandedEvent(null)}>
              ✕
            </button>
          </div>
          <div className="event-detail-content">
            <div className="event-stat">
              <span className="event-label">Glucose:</span>
              <span className="event-value">{expandedEvent.data.nadir} mg/dL</span>
            </div>
            <div className="event-stat">
              <span className="event-label">Duration:</span>
              <span className="event-value">
                {formatDuration(expandedEvent.data.duration)} ({formatTime(expandedEvent.data.startTime)} -{' '}
                {formatTime(expandedEvent.data.endTime)})
              </span>
            </div>
            <div className="event-stat">
              <span className="event-label">Nadir:</span>
              <span className="event-value">
                {expandedEvent.data.nadir} mg/dL at {formatTime(expandedEvent.data.nadirTime)}
              </span>
            </div>

            <div className="contextual-data">
              <h4>Contextual Data:</h4>
              <ul>
                <li>Time of day: {expandedEvent.data.isDayTime ? 'Daytime' : 'Nighttime'}</li>
                {/* Additional context would come from vitals, meals, activities */}
                <li>Last meal: Check meals before this time</li>
                <li>Activity: Check activity data</li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default DailyView;
