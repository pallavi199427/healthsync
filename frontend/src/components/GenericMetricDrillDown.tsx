import { useState, useMemo } from 'react';
import { GlucoseReading, Meal } from '../types';
import DrillDownChart, { ChartDataPoint } from './DrillDownChart';
import GlucoseTimelineChart from './GlucoseTimelineChart';
import { getAvgGlucoseByWeek, getAvgGlucoseByDay } from '../services/avgGlucoseService';
import { getMetricByWeek, getMetricByDay } from '../services/metricsService';
import { format, parseISO, startOfDay, endOfDay } from 'date-fns';
import './GenericMetricDrillDown.css';

interface GenericMetricDrillDownProps {
  readings: GlucoseReading[];
  meals: Meal[];
  startDate: Date;
  endDate: Date;
  metricType: 'avgGlucose' | 'nauc' | 'mealSpikes' | 'cv';
  title: string;
  yAxisLabel: string;
  color: string;
}

type ViewLevel = 'week' | 'day' | 'detail';

function GenericMetricDrillDown({
  readings,
  meals,
  startDate,
  endDate,
  metricType,
  title,
  yAxisLabel,
  color
}: GenericMetricDrillDownProps) {
  const [viewLevel, setViewLevel] = useState<ViewLevel>('week');
  const [selectedWeekData, setSelectedWeekData] = useState<any>(null);
  const [selectedDayData, setSelectedDayData] = useState<any>(null);

  const weekData = useMemo(() => {
    if (metricType === 'avgGlucose') {
      return getAvgGlucoseByWeek(readings, startDate, endDate);
    } else {
      return getMetricByWeek(readings, meals, startDate, endDate, metricType);
    }
  }, [readings, meals, startDate, endDate, metricType]);

  const dayData = useMemo(() => {
    if (!selectedWeekData) return [];
    if (metricType === 'avgGlucose') {
      return getAvgGlucoseByDay(readings, selectedWeekData.startDate);
    } else {
      return getMetricByDay(readings, meals, selectedWeekData.startDate, metricType);
    }
  }, [readings, meals, selectedWeekData, metricType]);

  // Filter readings for selected day
  const dayReadings = useMemo(() => {
    if (!selectedDayData || !selectedDayData.date) return [];
    const dayDate = parseISO(selectedDayData.date);
    const dayStart = startOfDay(dayDate);
    const dayEnd = endOfDay(dayDate);

    return readings.filter(r => {
      const readingTime = new Date(r.timestamp);
      return readingTime >= dayStart && readingTime <= dayEnd;
    });
  }, [readings, selectedDayData]);

  const handleWeekClick = (dataPoint: ChartDataPoint) => {
    setSelectedWeekData(dataPoint.metadata);
    setViewLevel('day');
  };

  const handleDayClick = (dataPoint: ChartDataPoint) => {
    setSelectedDayData(dataPoint.metadata);
    setViewLevel('detail');
  };

  const handleBack = () => {
    if (viewLevel === 'detail') {
      setSelectedDayData(null);
      setViewLevel('day');
    } else if (viewLevel === 'day') {
      setSelectedWeekData(null);
      setViewLevel('week');
    }
  };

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
    if (viewLevel === 'week') return `${title} by Week`;
    if (viewLevel === 'day' && selectedWeekData) {
      return `${title} - Week ${selectedWeekData.weekNumber} (${format(selectedWeekData.startDate, 'MMM d')} - ${format(selectedWeekData.endDate, 'MMM d')})`;
    }
    return title;
  }, [viewLevel, selectedWeekData, title]);

  return (
    <div className="generic-metric-drilldown">
      {viewLevel !== 'week' && (
        <div className="breadcrumb">
          <button className="breadcrumb-btn" onClick={handleBack}>← Back</button>
          <span className="breadcrumb-path">
            {viewLevel === 'day' && `Week ${selectedWeekData?.weekNumber}`}
            {viewLevel === 'detail' && selectedDayData && format(new Date(selectedDayData.date), 'EEEE, MMM d, yyyy')}
          </span>
        </div>
      )}

      {(viewLevel === 'week' || viewLevel === 'day') && (
        <DrillDownChart
          data={chartData}
          title={chartTitle}
          yAxisLabel={yAxisLabel}
          height={280}
          color={color}
          onBarClick={viewLevel === 'week' ? handleWeekClick : handleDayClick}
        />
      )}

      {viewLevel === 'detail' && selectedDayData && (
        <div className="detail-view">
          <h4>Day Summary - {format(new Date(selectedDayData.date), 'EEEE, MMM d, yyyy')}</h4>
          <div className="detail-stats">
            <div className="stat-card">
              <div className="stat-label">Average</div>
              <div className="stat-value">{selectedDayData.value}</div>
              <div className="stat-unit">{yAxisLabel}</div>
            </div>
            {selectedDayData.min !== undefined && (
              <div className="stat-card">
                <div className="stat-label">Minimum</div>
                <div className="stat-value">{selectedDayData.min}</div>
                <div className="stat-unit">mg/dL</div>
              </div>
            )}
            {selectedDayData.max !== undefined && (
              <div className="stat-card">
                <div className="stat-label">Maximum</div>
                <div className="stat-value">{selectedDayData.max}</div>
                <div className="stat-unit">mg/dL</div>
              </div>
            )}
          </div>

          <div className="metric-timeline-section">
            <h4>24-Hour Glucose Timeline</h4>
            <GlucoseTimelineChart
              readings={dayReadings}
              events={[]}
              height={400}
              showZones={false}
              showEventToggles={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default GenericMetricDrillDown;
