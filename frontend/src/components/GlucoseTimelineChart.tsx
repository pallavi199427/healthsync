import { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import { GlucoseReading, ContextualEvent } from '../types';
import './GlucoseTimelineChart.css';

interface GlucoseTimelineChartProps {
  readings: GlucoseReading[];
  events?: ContextualEvent[];
  startTime?: string; // ISO timestamp for start (default: start of day)
  endTime?: string; // ISO timestamp for end (default: end of day)
  height?: number;
  showZones?: boolean; // Show TBR/TIR/TAR background zones
  showEventToggles?: boolean; // Show checkboxes to toggle event types
}

// Glucose range thresholds
const GLUCOSE_RANGES = {
  LOW_THRESHOLD: 70,
  HIGH_THRESHOLD: 180,
  MIN_DISPLAY: 40,
  MAX_DISPLAY: 400
};

// Event icons/colors
const EVENT_CONFIG = {
  meal: { icon: '🍽️', color: '#3B82F6', label: 'Meals' },
  medication: { icon: '💊', color: '#8B5CF6', label: 'Medication' },
  activity: { icon: '🏃', color: '#10B981', label: 'Activity' },
  sleep: { icon: '😴', color: '#6B7280', label: 'Sleep' },
  stress: { icon: '😰', color: '#F59E0B', label: 'Stress' }
};

function GlucoseTimelineChart({
  readings,
  events = [],
  startTime: _startTime,
  endTime: _endTime,
  height = 400,
  showZones = true,
  showEventToggles: _showEventToggles = true
}: GlucoseTimelineChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!svgRef.current || readings.length === 0) return;

    // Clear previous chart
    d3.select(svgRef.current).selectAll('*').remove();

    const margin = { top: 40, right: 40, bottom: 60, left: 60 };
    const width = svgRef.current.clientWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Parse timestamps
    const parseTime = d3.utcParse('%Y-%m-%dT%H:%M:%S.%LZ');
    const formatTime = d3.timeFormat('%H:%M');

    const dataPoints = readings.map(r => ({
      time: parseTime(r.timestamp) || new Date(r.timestamp),
      value: r.value
    })).filter(d => d.time !== null);

    if (dataPoints.length === 0) return;

    // Time range
    const timeExtent = d3.extent(dataPoints, d => d.time) as [Date, Date];
    const xScale = d3.scaleTime()
      .domain(timeExtent)
      .range([0, width]);

    // Glucose scale
    const yScale = d3.scaleLinear()
      .domain([GLUCOSE_RANGES.MIN_DISPLAY, GLUCOSE_RANGES.MAX_DISPLAY])
      .range([chartHeight, 0])
      .nice();

    // Draw background zones (TBR/TIR/TAR)
    if (showZones) {
      // TAR zone (above 180)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', 0)
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_RANGES.HIGH_THRESHOLD))
        .attr('fill', '#FEF3C7')
        .attr('opacity', 0.3);

      // TIR zone (70-180)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', yScale(GLUCOSE_RANGES.HIGH_THRESHOLD))
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_RANGES.LOW_THRESHOLD) - yScale(GLUCOSE_RANGES.HIGH_THRESHOLD))
        .attr('fill', '#D1FAE5')
        .attr('opacity', 0.3);

      // TBR zone (below 70)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', yScale(GLUCOSE_RANGES.LOW_THRESHOLD))
        .attr('width', width)
        .attr('height', chartHeight - yScale(GLUCOSE_RANGES.LOW_THRESHOLD))
        .attr('fill', '#FEE2E2')
        .attr('opacity', 0.3);

      // Threshold lines
      svg.append('line')
        .attr('x1', 0)
        .attr('x2', width)
        .attr('y1', yScale(GLUCOSE_RANGES.HIGH_THRESHOLD))
        .attr('y2', yScale(GLUCOSE_RANGES.HIGH_THRESHOLD))
        .attr('stroke', '#F59E0B')
        .attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '5,5');

      svg.append('line')
        .attr('x1', 0)
        .attr('x2', width)
        .attr('y1', yScale(GLUCOSE_RANGES.LOW_THRESHOLD))
        .attr('y2', yScale(GLUCOSE_RANGES.LOW_THRESHOLD))
        .attr('stroke', '#DC2626')
        .attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '5,5');
    }

    // X-axis
    const xAxis = d3.axisBottom(xScale)
      .ticks(12)
      .tickFormat(d => formatTime(d as Date));

    svg.append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(xAxis)
      .selectAll('text')
      .style('font-size', '11px')
      .style('fill', '#6B7280');

    // Y-axis
    const yAxis = d3.axisLeft(yScale)
      .ticks(8)
      .tickFormat(d => `${d}`);

    svg.append('g')
      .call(yAxis)
      .selectAll('text')
      .style('font-size', '11px')
      .style('fill', '#6B7280');

    // Y-axis label
    svg.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('y', -45)
      .attr('x', -chartHeight / 2)
      .attr('text-anchor', 'middle')
      .style('font-size', '12px')
      .style('font-weight', '600')
      .style('fill', '#374151')
      .text('Glucose (mg/dL)');

    // Grid lines
    svg.append('g')
      .attr('class', 'grid')
      .call(d3.axisLeft(yScale)
        .ticks(8)
        .tickSize(-width)
        .tickFormat(() => '')
      )
      .selectAll('line')
      .style('stroke', '#E5E7EB')
      .style('stroke-opacity', 0.5)
      .style('stroke-dasharray', '3,3');

    // Glucose line
    const line = d3.line<{ time: Date; value: number }>()
      .x(d => xScale(d.time))
      .y(d => yScale(d.value))
      .curve(d3.curveMonotoneX);

    svg.append('path')
      .datum(dataPoints)
      .attr('class', 'glucose-line')
      .attr('fill', 'none')
      .attr('stroke', '#3B82F6')
      .attr('stroke-width', 2.5)
      .attr('d', line);

    // Add gradient fill under the line
    const areaGradient = svg.append('defs')
      .append('linearGradient')
      .attr('id', 'area-gradient')
      .attr('gradientUnits', 'userSpaceOnUse')
      .attr('x1', 0)
      .attr('y1', yScale(GLUCOSE_RANGES.MAX_DISPLAY))
      .attr('x2', 0)
      .attr('y2', yScale(GLUCOSE_RANGES.MIN_DISPLAY));

    areaGradient.append('stop')
      .attr('offset', '0%')
      .attr('stop-color', '#3B82F6')
      .attr('stop-opacity', 0.15);

    areaGradient.append('stop')
      .attr('offset', '100%')
      .attr('stop-color', '#3B82F6')
      .attr('stop-opacity', 0.05);

    const area = d3.area<{ time: Date; value: number }>()
      .x(d => xScale(d.time))
      .y0(chartHeight)
      .y1(d => yScale(d.value))
      .curve(d3.curveMonotoneX);

    svg.append('path')
      .datum(dataPoints)
      .attr('class', 'glucose-area')
      .attr('fill', 'url(#area-gradient)')
      .attr('d', area);

    // Tooltip
    const tooltip = d3.select('body')
      .selectAll('.glucose-timeline-tooltip')
      .data([null])
      .join('div')
      .attr('class', 'glucose-timeline-tooltip')
      .style('position', 'absolute')
      .style('visibility', 'hidden')
      .style('background', 'rgba(0, 0, 0, 0.9)')
      .style('color', '#fff')
      .style('padding', '10px 14px')
      .style('border-radius', '8px')
      .style('font-size', '12px')
      .style('pointer-events', 'none')
      .style('z-index', '10000')
      .style('box-shadow', '0 4px 12px rgba(0,0,0,0.3)')
      .style('line-height', '1.5');

    // Interactive overlay for tooltip
    svg.append('rect')
      .attr('class', 'overlay')
      .attr('width', width)
      .attr('height', chartHeight)
      .attr('fill', 'none')
      .attr('pointer-events', 'all')
      .on('mousemove', function(event) {
        const [mouseX] = d3.pointer(event);
        const xTime = xScale.invert(mouseX);

        // Find closest data point
        const bisect = d3.bisector((d: { time: Date; value: number }) => d.time).left;
        const index = bisect(dataPoints, xTime);
        const d0 = dataPoints[index - 1];
        const d1 = dataPoints[index];

        if (!d0 && !d1) return;

        const closest = !d1 ? d0 : !d0 ? d1 :
          xTime.getTime() - d0.time.getTime() > d1.time.getTime() - xTime.getTime() ? d1 : d0;

        // Show tooltip
        const glucoseColor = closest.value < GLUCOSE_RANGES.LOW_THRESHOLD ? '#DC2626' :
                            closest.value > GLUCOSE_RANGES.HIGH_THRESHOLD ? '#F59E0B' :
                            '#10B981';

        tooltip
          .style('visibility', 'visible')
          .html(`<div style="font-weight: 600; margin-bottom: 4px;">${formatTime(closest.time)}</div>
                 <div style="color: ${glucoseColor}; font-size: 18px; font-weight: 700; font-family: monospace;">
                   ${closest.value} <span style="font-size: 12px; font-weight: 500;">mg/dL</span>
                 </div>`);
      })
      .on('mousemove', function(event) {
        tooltip
          .style('top', (event.pageY - 70) + 'px')
          .style('left', (event.pageX + 15) + 'px');
      })
      .on('mouseout', function() {
        tooltip.style('visibility', 'hidden');
      });

    // Event markers
    if (events.length > 0) {
      const eventGroups = svg.append('g').attr('class', 'event-markers');

      events.forEach(event => {
        const eventTime = parseTime(event.data.timestamp) || new Date(event.data.timestamp);
        if (!eventTime) return;

        const config = EVENT_CONFIG[event.type];
        const xPos = xScale(eventTime);

        // Event marker circle
        const marker = eventGroups.append('g')
          .attr('class', `event-marker event-${event.type}`)
          .attr('transform', `translate(${xPos}, -15)`);

        marker.append('circle')
          .attr('r', 14)
          .attr('fill', config.color)
          .attr('stroke', '#fff')
          .attr('stroke-width', 2)
          .style('cursor', 'pointer');

        marker.append('text')
          .attr('text-anchor', 'middle')
          .attr('dy', 5)
          .style('font-size', '14px')
          .text(config.icon);

        // Event tooltip
        marker.on('mouseover', function() {
          let details = '';
          switch (event.type) {
            case 'meal':
              details = `${event.data.name || 'Meal'}<br/>${event.data.carbs ? `Carbs: ${event.data.carbs}g` : ''}`;
              break;
            case 'medication':
              details = `${event.data.medication}<br/>${event.data.units} units (${event.data.type})`;
              break;
            case 'activity':
              details = `${event.data.type}<br/>${event.data.duration} min (${event.data.intensity})`;
              break;
            case 'sleep':
              details = `Sleep: ${event.data.duration} min<br/>Quality: ${event.data.quality}`;
              break;
            case 'stress':
              details = `Stress: ${event.data.level}<br/>${event.data.trigger || ''}`;
              break;
          }

          tooltip
            .style('visibility', 'visible')
            .html(`<div style="font-weight: 600; margin-bottom: 4px;">${config.label}</div>
                   <div style="font-size: 11px; opacity: 0.9;">${formatTime(eventTime)}</div>
                   <div style="margin-top: 6px; font-size: 12px;">${details}</div>`);
        })
        .on('mousemove', function(e) {
          tooltip
            .style('top', (e.pageY - 80) + 'px')
            .style('left', (e.pageX + 15) + 'px');
        })
        .on('mouseout', function() {
          tooltip.style('visibility', 'hidden');
        });
      });
    }

  }, [readings, events, _startTime, _endTime, height, showZones]);

  return (
    <div className="glucose-timeline-chart" ref={containerRef}>
      <svg
        ref={svgRef}
        className="chart-svg"
        width="100%"
        height={height}
      />
    </div>
  );
}

export default GlucoseTimelineChart;
