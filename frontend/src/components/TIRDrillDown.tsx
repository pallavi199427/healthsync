import { useState, useMemo } from 'react';
import { GlucoseReading } from '../types';
import { getTIRByWeek, getTIRByDay, getTIRDetail, TIRWeekData, TIRDayData } from '../services/tirService';
import { format, parseISO, startOfDay, endOfDay } from 'date-fns';
import TimeInRangeBar from './TimeInRangeBar';
import DrillDownChart, { ChartDataPoint } from './DrillDownChart';
import GlucoseTimelineChart from './GlucoseTimelineChart';
import './TIRDrillDown.css';

interface TIRDrillDownProps {
  readings: GlucoseReading[];
  startDate: Date;
  endDate: Date;
}

type ViewLevel = 'week' | 'day' | 'detail';

function TIRDrillDown({ readings, startDate, endDate }: TIRDrillDownProps) {
  const [viewLevel, setViewLevel] = useState<ViewLevel>('week');
  const [selectedWeek, setSelectedWeek] = useState<TIRWeekData | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const weekData = useMemo(() => getTIRByWeek(readings, startDate, endDate), [readings, startDate, endDate]);
  const dayData = useMemo(() => selectedWeek ? getTIRByDay(readings, selectedWeek.startDate) : [], [readings, selectedWeek]);
  const detailData = useMemo(() => selectedDay ? getTIRDetail(readings, selectedDay) : null, [readings, selectedDay]);

  // Filter readings for selected day
  const dayReadings = useMemo(() => {
    if (!selectedDay) return [];
    const dayDate = parseISO(selectedDay);
    const dayStart = startOfDay(dayDate);
    const dayEnd = endOfDay(dayDate);

    return readings.filter(r => {
      const readingTime = new Date(r.timestamp);
      return readingTime >= dayStart && readingTime <= dayEnd;
    });
  }, [readings, selectedDay]);

  // Convert week data to chart format
  const weekChartData: ChartDataPoint[] = useMemo(() => {
    return weekData.map(week => ({
      label: week.weekLabel,
      value: week.tir,
      tbr: week.tbr,
      tir: week.tir,
      tar: week.tar,
      metadata: week
    }));
  }, [weekData]);

  // Convert day data to chart format
  const dayChartData: ChartDataPoint[] = useMemo(() => {
    return dayData.map(day => ({
      label: day.dayLabel,
      value: day.tir,
      tbr: day.tbr,
      tir: day.tir,
      tar: day.tar,
      metadata: day
    }));
  }, [dayData]);

  const handleWeekBarClick = (dataPoint: ChartDataPoint) => {
    const week = dataPoint.metadata as TIRWeekData;
    setSelectedWeek(week);
    setViewLevel('day');
  };

  const handleDayBarClick = (dataPoint: ChartDataPoint) => {
    const day = dataPoint.metadata as TIRDayData;
    setSelectedDay(day.date);
    setViewLevel('detail');
  };

  const handleBack = () => {
    if (viewLevel === 'detail') {
      setSelectedDay(null);
      setViewLevel('day');
    } else if (viewLevel === 'day') {
      setSelectedWeek(null);
      setViewLevel('week');
    }
  };

  return (
    <div className="tir-drilldown">
      {viewLevel !== 'week' && (
        <div className="breadcrumb">
          <button className="breadcrumb-btn" onClick={handleBack}>← Back</button>
          <span className="breadcrumb-path">
            {viewLevel === 'day' && `Week ${selectedWeek?.weekNumber}`}
            {viewLevel === 'detail' && selectedDay && format(new Date(selectedDay), 'EEEE, MMM d, yyyy')}
          </span>
        </div>
      )}

      {viewLevel === 'week' && (
        <div className="tir-chart-view">
          <DrillDownChart
            data={weekChartData}
            title="Time In Range by Week"
            yAxisLabel="Percentage %"
            height={300}
            showStacked={true}
            onBarClick={handleWeekBarClick}
          />
        </div>
      )}

      {viewLevel === 'day' && (
        <div className="tir-chart-view">
          <DrillDownChart
            data={dayChartData}
            title="Time In Range by Day"
            yAxisLabel="Percentage %"
            height={300}
            showStacked={true}
            onBarClick={handleDayBarClick}
          />
        </div>
      )}

      {viewLevel === 'detail' && detailData && (
        <div className="tir-detail">
          <div className="detail-stats">
            <div className="stat-card tbr">
              <div className="stat-label">Time Below Range</div>
              <div className="stat-value">{detailData.tbr}%</div>
              <div className="stat-info">{detailData.tbrHours.toFixed(1)} hours • {detailData.tbrEpisodes} episodes</div>
            </div>
            <div className="stat-card tir">
              <div className="stat-label">Time In Range</div>
              <div className="stat-value">{detailData.tir}%</div>
              <div className="stat-info">{detailData.tirHours.toFixed(1)} hours</div>
            </div>
            <div className="stat-card tar">
              <div className="stat-label">Time Above Range</div>
              <div className="stat-value">{detailData.tar}%</div>
              <div className="stat-info">{detailData.tarHours.toFixed(1)} hours • {detailData.tarEpisodes} episodes</div>
            </div>
          </div>
          <div className="tir-bar-large">
            <TimeInRangeBar tbr={detailData.tbr} tir={detailData.tir} tar={detailData.tar} showPercentages />
          </div>

          <div className="tir-timeline-section">
            <h4>24-Hour Glucose Timeline</h4>
            <GlucoseTimelineChart
              readings={dayReadings}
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

export default TIRDrillDown;
