import { useState, useMemo } from 'react';
import { GlucoseReading } from '../types';
import DrillDownChart, { ChartDataPoint } from './DrillDownChart';
import GlucoseTimelineChart from './GlucoseTimelineChart';
import { getGlucoseDipsByWeek, getGlucoseDipsByDay, getGlucoseDipsDetail, WeekData, DayData } from '../services/glucoseDipsService';
import { GlucoseDip } from '../utils/glucoseCalculations';
import { format, subHours, addHours } from 'date-fns';
import './GlucoseDipsDrillDown.css';

interface GlucoseDipsDrillDownProps {
  readings: GlucoseReading[];
  startDate: Date;
  endDate: Date;
}

type ViewLevel = 'week' | 'day' | 'detail' | 'dip';

function GlucoseDipsDrillDown({ readings, startDate, endDate }: GlucoseDipsDrillDownProps) {
  const [viewLevel, setViewLevel] = useState<ViewLevel>('week');
  const [selectedWeek, setSelectedWeek] = useState<WeekData | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedDip, setSelectedDip] = useState<GlucoseDip | null>(null);

  // Week-level data
  const weekData = useMemo(() => {
    return getGlucoseDipsByWeek(readings, startDate, endDate);
  }, [readings, startDate, endDate]);

  // Day-level data (for selected week)
  const dayData = useMemo(() => {
    if (!selectedWeek) return [];
    return getGlucoseDipsByDay(readings, selectedWeek.startDate);
  }, [readings, selectedWeek]);

  // Detail-level data (for selected day)
  const detailData = useMemo(() => {
    if (!selectedDay) return null;
    return getGlucoseDipsDetail(readings, selectedDay);
  }, [readings, selectedDay]);

  const handleWeekClick = (dataPoint: ChartDataPoint) => {
    const week = dataPoint.metadata as WeekData;
    setSelectedWeek(week);
    setViewLevel('day');
  };

  const handleDayClick = (dataPoint: ChartDataPoint) => {
    const day = dataPoint.metadata as DayData;
    setSelectedDay(day.date);
    setViewLevel('detail');
  };

  const handleDipClick = (dip: GlucoseDip) => {
    setSelectedDip(dip);
    setViewLevel('dip');
  };

  const handleBack = () => {
    if (viewLevel === 'dip') {
      setSelectedDip(null);
      setViewLevel('detail');
    } else if (viewLevel === 'detail') {
      setSelectedDay(null);
      setViewLevel('day');
    } else if (viewLevel === 'day') {
      setSelectedWeek(null);
      setViewLevel('week');
    }
  };

  // Filter readings for individual dip (±2 hours around nadir)
  const dipReadings = useMemo(() => {
    if (!selectedDip) return [];
    const nadirTime = new Date(selectedDip.nadirTime);
    const startTime = subHours(nadirTime, 2);
    const endTime = addHours(nadirTime, 2);

    return readings.filter(r => {
      const readingTime = new Date(r.timestamp);
      return readingTime >= startTime && readingTime <= endTime;
    });
  }, [readings, selectedDip]);

  // Prepare chart data based on current view level
  const chartData: ChartDataPoint[] = useMemo(() => {
    if (viewLevel === 'week') {
      return weekData.map(w => ({
        label: w.weekLabel,
        value: w.value,
        metadata: w
      }));
    } else if (viewLevel === 'day') {
      return dayData.map(d => ({
        label: d.dayLabel,
        value: d.value,
        metadata: d
      }));
    }
    return [];
  }, [viewLevel, weekData, dayData]);

  const chartTitle = useMemo(() => {
    if (viewLevel === 'week') return 'Glucose Dips by Week';
    if (viewLevel === 'day' && selectedWeek) {
      return `Glucose Dips - Week ${selectedWeek.weekNumber} (${format(selectedWeek.startDate, 'MMM d')} - ${format(selectedWeek.endDate, 'MMM d, yyyy')})`;
    }
    return 'Glucose Dips';
  }, [viewLevel, selectedWeek]);

  return (
    <div className="glucose-dips-drilldown">
      {/* Navigation breadcrumb */}
      {viewLevel !== 'week' && (
        <div className="breadcrumb">
          <button className="breadcrumb-btn" onClick={handleBack}>
            ← Back
          </button>
          <span className="breadcrumb-path">
            {viewLevel === 'day' && `Week ${selectedWeek?.weekNumber}`}
            {viewLevel === 'detail' && selectedDay && `${format(new Date(selectedDay), 'EEEE, MMM d, yyyy')}`}
            {viewLevel === 'dip' && selectedDip && `Dip at ${format(new Date(selectedDip.nadirTime), 'h:mm a')}`}
          </span>
        </div>
      )}

      {/* Chart view for week and day levels */}
      {(viewLevel === 'week' || viewLevel === 'day') && (
        <DrillDownChart
          data={chartData}
          title={chartTitle}
          yAxisLabel="Number of Dips"
          height={280}
          color="#DC2626"
          onBarClick={viewLevel === 'week' ? handleWeekClick : handleDayClick}
        />
      )}

      {/* Detail view for specific day */}
      {viewLevel === 'detail' && detailData && (
        <div className="dips-detail">
          <h4>Daily Summary</h4>
          <div className="detail-stats">
            <div className="stat-card">
              <div className="stat-label">Total Dips</div>
              <div className="stat-value">{detailData.summary.total}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Daytime</div>
              <div className="stat-value day">{detailData.summary.dayTime}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Nighttime</div>
              <div className="stat-value night">{detailData.summary.nightTime}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Avg Duration</div>
              <div className="stat-value">{Math.round(detailData.summary.avgDuration)} min</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Avg Nadir</div>
              <div className="stat-value">{Math.round(detailData.summary.avgNadir)} mg/dL</div>
            </div>
          </div>

          <h4>Individual Dip Events (Click to see details)</h4>
          <div className="dips-list">
            {detailData.dips.map((dip, idx) => (
              <div key={idx} className="dip-event" onClick={() => handleDipClick(dip)}>
                <div className="dip-time">
                  {format(new Date(dip.nadirTime), 'h:mm a')}
                  <span className={`dip-type ${dip.isDayTime ? 'day' : 'night'}`}>
                    {dip.isDayTime ? '☀️ Day' : '🌙 Night'}
                  </span>
                </div>
                <div className="dip-info">
                  <span className="dip-nadir">Nadir: <strong>{dip.nadir} mg/dL</strong></span>
                  <span className="dip-duration">Duration: {Math.round(dip.duration)} min</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Individual dip timeline view */}
      {viewLevel === 'dip' && selectedDip && (
        <div className="dip-timeline-view">
          <div className="dip-summary-card">
            <h3>Dip Event Details</h3>
            <div className="dip-summary-grid">
              <div className="summary-item">
                <span className="summary-label">Time</span>
                <span className="summary-value">{format(new Date(selectedDip.nadirTime), 'h:mm a')}</span>
              </div>
              <div className="summary-item">
                <span className="summary-label">Nadir</span>
                <span className="summary-value critical">{selectedDip.nadir} mg/dL</span>
              </div>
              <div className="summary-item">
                <span className="summary-label">Duration</span>
                <span className="summary-value">{Math.round(selectedDip.duration)} min</span>
              </div>
              <div className="summary-item">
                <span className="summary-label">Period</span>
                <span className="summary-value">{selectedDip.isDayTime ? '☀️ Daytime' : '🌙 Nighttime'}</span>
              </div>
            </div>
          </div>

          <div className="dip-timeline-section">
            <h4>Glucose Timeline (±2 hours around dip)</h4>
            <GlucoseTimelineChart
              readings={dipReadings}
              events={[]}
              height={400}
              showZones={true}
              showEventToggles={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default GlucoseDipsDrillDown;
