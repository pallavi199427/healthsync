import { useEffect, useRef, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { format } from 'date-fns';
import { GlucoseReading } from '../types';
import { GLUCOSE_THRESHOLDS } from '../utils/glucoseCalculations';
import { Pill } from './shared/primitives';
import './CGMChart.css';

interface CGMChartProps {
  readings: GlucoseReading[];
  height?: number;
  targetThresholds?: {
    range_high?: number;
    range_low?: number;
  };
}

interface Tooltip {
  visible: boolean;
  x: number;
  y: number;
  time: string;
  value: number;
  alert?: boolean;
}

// Rolling average over `window` neighbors — smooths visual path without dropping points
function rollingAverage(data: { time: Date; value: number }[], window: number) {
  return data.map((d, i) => {
    const half = Math.floor(window / 2);
    const start = Math.max(0, i - half);
    const end = Math.min(data.length - 1, i + half);
    let sum = 0;
    for (let j = start; j <= end; j++) sum += data[j].value;
    return { time: d.time, value: sum / (end - start + 1) };
  });
}

function CGMChart({ readings, height = 300, targetThresholds }: CGMChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<Tooltip>({ visible: false, x: 0, y: 0, time: '', value: 0 });

  const metrics = useMemo(() => {
    if (readings.length === 0) {
      return { current: null, tone: 'slate' as const, statusLabel: 'No data', tir: null };
    }

    const rangeHigh = targetThresholds?.range_high ?? GLUCOSE_THRESHOLDS.HIGH;
    const rangeLow = targetThresholds?.range_low ?? GLUCOSE_THRESHOLDS.LOW;

    const sorted = [...readings].sort((a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const current = sorted[0].value;
    let tone: 'critical' | 'warning' | 'success' | 'info';

    if (current < rangeLow) tone = 'critical';
    else if (current <= rangeHigh) tone = 'success';
    else if (current <= GLUCOSE_THRESHOLDS.VERY_HIGH) tone = 'warning';
    else tone = 'critical';

    const statusLabel =
      current >= rangeLow && current <= rangeHigh ? 'In range' :
      current < rangeLow ? 'Low' : 'High';

    const inRange = readings.filter(r => r.value >= rangeLow && r.value <= rangeHigh).length;
    const tir = Math.round((inRange / readings.length) * 100);

    return { current, statusLabel, tone, tir };
  }, [readings, targetThresholds]);

  const processedData = useMemo(() => {
    if (readings.length === 0) return [];
    return readings.map(r => ({
      time: new Date(r.timestamp),
      value: r.value
    })).sort((a, b) => a.time.getTime() - b.time.getTime());
  }, [readings]);

  // Smoothed path — rolling average over 7 readings (~35 min window for 5-min CGM)
  const smoothedData = useMemo(() => rollingAverage(processedData, 7), [processedData]);

  useEffect(() => {
    if (!svgRef.current || processedData.length === 0) return;

    d3.select(svgRef.current).selectAll('*').remove();

    const rangeHigh = targetThresholds?.range_high ?? GLUCOSE_THRESHOLDS.HIGH;
    const rangeLow = targetThresholds?.range_low ?? GLUCOSE_THRESHOLDS.LOW;

    const margin = { top: 20, right: 24, bottom: 32, left: 48 };
    const containerWidth = svgRef.current.clientWidth;
    const width = containerWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current)
      .attr('width', containerWidth)
      .attr('height', height)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const xScale = d3.scaleTime()
      .domain(d3.extent(processedData, d => d.time) as [Date, Date])
      .range([0, width]);

    const yScale = d3.scaleLinear()
      .domain([40, 250])
      .range([chartHeight, 0]);

    // Clip path — constrains fill/curve to chart bounds
    const defs = svg.append('defs');
    defs.append('clipPath').attr('id', 'cgm-clip')
      .append('rect').attr('width', width).attr('height', chartHeight);

    // Background
    svg.append('rect')
      .attr('x', 0).attr('y', 0)
      .attr('width', width).attr('height', chartHeight)
      .attr('fill', '#EEF4FB')
      .attr('rx', 6);

    // In-range band — subtle mint, driven by patient-specific targets
    svg.append('rect')
      .attr('x', 0)
      .attr('y', yScale(rangeHigh))
      .attr('width', width)
      .attr('height', yScale(rangeLow) - yScale(rangeHigh))
      .attr('fill', '#D1FAE5')
      .attr('opacity', 0.55);

    // Threshold dashed lines
    [rangeLow, rangeHigh].forEach(threshold => {
      svg.append('line')
        .attr('x1', 0).attr('x2', width)
        .attr('y1', yScale(threshold)).attr('y2', yScale(threshold))
        .attr('stroke', '#34d399')
        .attr('stroke-dasharray', '5,5')
        .attr('stroke-width', 1)
        .attr('opacity', 0.7);
    });

    // Gradient definition — clipped so it only fills inside chart bounds
    const gradient = defs.append('linearGradient')
      .attr('id', 'cgm-fill-gradient')
      .attr('x1', '0').attr('y1', '0')
      .attr('x2', '0').attr('y2', '1');
    gradient.append('stop').attr('offset', '0%').attr('stop-color', '#38bdf8').attr('stop-opacity', 0.22);
    gradient.append('stop').attr('offset', '80%').attr('stop-color', '#38bdf8').attr('stop-opacity', 0.04);
    gradient.append('stop').attr('offset', '100%').attr('stop-color', '#38bdf8').attr('stop-opacity', 0);

    // Area fill — uses smoothed path, clipped to chart bounds
    const area = d3.area<{ time: Date; value: number }>()
      .x(d => xScale(d.time))
      .y0(chartHeight)
      .y1(d => yScale(d.value))
      .curve(d3.curveCatmullRom.alpha(0.5));

    svg.append('path')
      .datum(smoothedData)
      .attr('clip-path', 'url(#cgm-clip)')
      .attr('fill', 'url(#cgm-fill-gradient)')
      .attr('d', area);

    // Smooth curve — drawn on smoothed data
    const line = d3.line<{ time: Date; value: number }>()
      .x(d => xScale(d.time))
      .y(d => yScale(d.value))
      .curve(d3.curveCatmullRom.alpha(0.5));

    svg.append('path')
      .datum(smoothedData)
      .attr('clip-path', 'url(#cgm-clip)')
      .attr('fill', 'none')
      .attr('stroke', '#0ea5e9')
      .attr('stroke-width', 2)
      .attr('stroke-linecap', 'round')
      .attr('d', line);

    // Very low flags — diamond markers at readings < 54 mg/dL
    const veryLowPoints = processedData.filter(d => d.value < GLUCOSE_THRESHOLDS.VERY_LOW);
    veryLowPoints.forEach(d => {
      const cx = xScale(d.time);
      const cy = yScale(d.value);
      const s = 6; // half-size of diamond
      svg.append('path')
        .attr('d', `M${cx},${cy - s} L${cx + s},${cy} L${cx},${cy + s} L${cx - s},${cy} Z`)
        .attr('fill', '#ef4444')
        .attr('opacity', 0.9);
      // Alert tick on x-axis
      svg.append('line')
        .attr('x1', cx).attr('x2', cx)
        .attr('y1', chartHeight + 2).attr('y2', chartHeight + 8)
        .attr('stroke', '#ef4444')
        .attr('stroke-width', 2)
        .attr('opacity', 0.7);
    });

    // Current reading dot on last raw point
    const last = processedData[processedData.length - 1];
    svg.append('circle')
      .attr('cx', xScale(last.time))
      .attr('cy', yScale(last.value))
      .attr('r', 5)
      .attr('fill', '#0ea5e9')
      .attr('stroke', '#fff')
      .attr('stroke-width', 2);

    // Invisible hover targets on raw data for accurate tooltip
    svg.selectAll('.cgm-dot')
      .data(processedData)
      .enter()
      .append('circle')
      .attr('class', 'cgm-dot')
      .attr('cx', d => xScale(d.time))
      .attr('cy', d => yScale(d.value))
      .attr('r', 6)
      .attr('fill', 'transparent')
      .on('mouseover', function(event, d) {
        setTooltip({ visible: true, x: event.pageX, y: event.pageY, time: format(d.time, 'HH:mm'), value: d.value, alert: d.value < GLUCOSE_THRESHOLDS.VERY_LOW });
      })
      .on('mousemove', function(event) {
        setTooltip(prev => ({ ...prev, x: event.pageX, y: event.pageY }));
      })
      .on('mouseout', function() {
        setTooltip(prev => ({ ...prev, visible: false }));
      });

    // X axis
    const [, xMax] = xScale.domain();
    const xAxis = d3.axisBottom(xScale)
      .ticks(5)
      .tickFormat((d) => {
        const date = d as Date;
        const h = date.getHours();
        const isLast = Math.abs(date.getTime() - xMax.getTime()) < 30 * 60 * 1000;
        if (isLast) return 'now';
        if (h === 0) return '12am';
        if (h < 12) return `${h}am`;
        if (h === 12) return '12pm';
        return `${h - 12}pm`;
      });

    svg.append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(xAxis)
      .attr('color', '#94a3b8')
      .selectAll('text')
      .attr('font-size', '11px')
      .attr('fill', '#94a3b8')
      .attr('font-weight', '500');

    // Y axis
    svg.append('g')
      .call(d3.axisLeft(yScale).tickValues([40, 70, 110, 180, 250]).tickSize(0))
      .attr('color', '#94a3b8')
      .selectAll('text')
      .attr('font-size', '11px')
      .attr('fill', '#94a3b8')
      .attr('dx', '-6px');

    // Horizontal grid lines at y-tick values — very subtle
    [70, 110, 180, 250].forEach(val => {
      svg.append('line')
        .attr('x1', 0).attr('x2', width)
        .attr('y1', yScale(val)).attr('y2', yScale(val))
        .attr('stroke', '#cbd5e1')
        .attr('stroke-width', 0.5)
        .attr('opacity', 0.4);
    });

    svg.selectAll('.domain').attr('stroke', 'none');

  }, [processedData, smoothedData, height]);

  if (!metrics.current) {
    return <div className="cgm-chart">No glucose data available</div>;
  }

  return (
    <div className="cgm-chart">
      <div className="cgm-hero-section">
        <div className="cgm-hero-left">
          <div className="cgm-value">{metrics.current}</div>
          <span className="cgm-unit">mg/dL</span>
        </div>
        <Pill tone={metrics.tone} dot={true}>
          {metrics.statusLabel}
        </Pill>
        {metrics.tir !== null && (
          <div className="cgm-tir">
            <span className="cgm-tir-label">TIR</span>
            <span className="cgm-tir-value">{metrics.tir}%</span>
          </div>
        )}
      </div>

      <div className="cgm-legend">
        <div className="cgm-legend-item">
          <div className="cgm-legend-dot"></div>
          <span className="cgm-legend-label">Glucose Reading</span>
        </div>
        <div className="cgm-legend-item">
          <div className="cgm-legend-line"></div>
          <span className="cgm-legend-label">In Range ({targetThresholds?.range_low ?? 70}–{targetThresholds?.range_high ?? 180} mg/dL)</span>
        </div>
      </div>

      <div className="cgm-chart-container" ref={containerRef}>
        <svg ref={svgRef} className="cgm-svg"></svg>
      </div>

      {tooltip.visible && (
        <div className="cgm-tooltip" style={{ left: `${tooltip.x + 12}px`, top: `${tooltip.y - 36}px` }}>
          <div className="cgm-tooltip-time">{tooltip.time}</div>
          <div className="cgm-tooltip-value" style={tooltip.alert ? { color: '#f87171' } : undefined}>
            {tooltip.value} mg/dL{tooltip.alert ? ' ⚠ Very Low' : ''}
          </div>
        </div>
      )}
    </div>
  );
}

export default CGMChart;
