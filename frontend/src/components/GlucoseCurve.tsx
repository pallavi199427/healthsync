import { useEffect, useRef, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { format, parseISO } from 'date-fns';
import { GlucoseReading } from '../types';
import { GlucoseDip, GLUCOSE_THRESHOLDS } from '../utils/glucoseCalculations';
import './GlucoseCurve.css';

interface GlucoseCurveProps {
  readings: GlucoseReading[];
  dips?: GlucoseDip[];
  height?: number;
  showThresholds?: boolean;
  onDipClick?: (dip: GlucoseDip) => void;
  selectedDate?: string;
  use24HourRange?: boolean;
}

function GlucoseCurve({
  readings,
  dips = [],
  height = 300,
  showThresholds = true,
  onDipClick,
  selectedDate,
  use24HourRange = false
}: GlucoseCurveProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{
    visible: boolean;
    x: number;
    y: number;
    data: { time: Date; value: number; zone: string; zoneColor: string } | null;
  }>({ visible: false, x: 0, y: 0, data: null });

  // Memoize processed data to avoid re-parsing on every render
  const processedData = useMemo(() => {
    if (readings.length === 0) return [];

    // Parse timestamps and create data points
    let data = readings.map(r => ({
      time: new Date(r.timestamp),
      value: r.value
    }));

    // Sample data if there are too many points
    const maxPoints = 150;
    if (data.length > maxPoints) {
      const step = Math.ceil(data.length / maxPoints);
      data = data.filter((_, index) => index % step === 0);
      // Always include first and last points
      if (data[0].time.getTime() !== new Date(readings[0].timestamp).getTime()) {
        data.unshift({ time: new Date(readings[0].timestamp), value: readings[0].value });
      }
      if (data[data.length - 1].time.getTime() !== new Date(readings[readings.length - 1].timestamp).getTime()) {
        data.push({ time: new Date(readings[readings.length - 1].timestamp), value: readings[readings.length - 1].value });
      }
    }

    return data;
  }, [readings]);

  // Memoize data hash to skip re-renders when content hasn't changed
  const dataHash = useMemo(() => {
    return JSON.stringify({
      readingsLength: readings.length,
      dipsLength: dips.length,
      height,
      showThresholds
    });
  }, [readings.length, dips.length, height, showThresholds]);

  useEffect(() => {
    if (!svgRef.current || readings.length === 0 || processedData.length === 0) return;

    // Clear previous chart
    d3.select(svgRef.current).selectAll('*').remove();

    const margin = { top: 20, right: 30, bottom: 40, left: 50 };
    const width = svgRef.current.clientWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Use memoized processed data
    const data = processedData;

    // Scales
    // Calculate time domain based on mode
    const timeDomain: [Date, Date] = (() => {
      if (use24HourRange && selectedDate && data.length > 0) {
        // Use full 24-hour range for the selected day
        const day = parseISO(selectedDate);
        const dayStart = new Date(day);
        dayStart.setHours(0, 0, 0, 0);
        const dayEnd = new Date(day);
        dayEnd.setHours(23, 59, 59, 999);
        return [dayStart, dayEnd];
      }
      // Default: use actual data extent
      return d3.extent(data, d => d.time) as [Date, Date];
    })();

    const xScale = d3.scaleTime()
      .domain(timeDomain)
      .range([0, width]);

    const yScale = d3.scaleLinear()
      .domain([40, Math.max(250, d3.max(data, d => d.value) || 250)])
      .range([chartHeight, 0])
      .nice();

    // Add threshold zones
    if (showThresholds) {
      // Critical low zone (below 54)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', yScale(GLUCOSE_THRESHOLDS.VERY_LOW))
        .attr('width', width)
        .attr('height', chartHeight - yScale(GLUCOSE_THRESHOLDS.VERY_LOW))
        .attr('fill', 'var(--health-severe)')
        .attr('opacity', 0.1);

      // Low zone (54-70)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', yScale(GLUCOSE_THRESHOLDS.LOW))
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_THRESHOLDS.VERY_LOW) - yScale(GLUCOSE_THRESHOLDS.LOW))
        .attr('fill', 'var(--glucose-low)')
        .attr('opacity', 0.1);

      // High zone (180-250)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', yScale(GLUCOSE_THRESHOLDS.VERY_HIGH))
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_THRESHOLDS.HIGH) - yScale(GLUCOSE_THRESHOLDS.VERY_HIGH))
        .attr('fill', 'var(--glucose-high)')
        .attr('opacity', 0.1);

      // Very high zone (above 250)
      svg.append('rect')
        .attr('x', 0)
        .attr('y', 0)
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_THRESHOLDS.VERY_HIGH))
        .attr('fill', 'var(--health-critical)')
        .attr('opacity', 0.1);

      // Threshold lines
      [GLUCOSE_THRESHOLDS.LOW, GLUCOSE_THRESHOLDS.HIGH].forEach(threshold => {
        svg.append('line')
          .attr('x1', 0)
          .attr('x2', width)
          .attr('y1', yScale(threshold))
          .attr('y2', yScale(threshold))
          .attr('stroke', 'var(--gray-500)')
          .attr('stroke-dasharray', '5,5')
          .attr('stroke-width', 1);
      });
    }

    // Area under curve (in range)
    const area = d3.area<{ time: Date; value: number }>()
      .x(d => xScale(d.time))
      .y0(chartHeight)
      .y1(d => yScale(d.value))
      .curve(d3.curveMonotoneX);

    svg.append('path')
      .datum(data)
      .attr('fill', 'var(--chart-area)')
      .attr('d', area);

    // Line
    const line = d3.line<{ time: Date; value: number }>()
      .x(d => xScale(d.time))
      .y(d => yScale(d.value))
      .curve(d3.curveCatmullRom.alpha(0.5)); // Smoother curve

    svg.append('path')
      .datum(data)
      .attr('fill', 'none')
      .attr('stroke', 'var(--chart-line)')
      .attr('stroke-width', 2.5)
      .attr('stroke-linecap', 'round')
      .attr('stroke-linejoin', 'round')
      .attr('d', line);

    // Add dip markers
    if (dips.length > 0) {
      dips.forEach(dip => {
        const dipTime = new Date(dip.nadirTime);
        const dipX = xScale(dipTime);
        const dipY = yScale(dip.nadir);

        // Marker group
        const marker = svg.append('g')
          .attr('class', 'dip-marker')
          .attr('transform', `translate(${dipX},${dipY})`)
          .style('cursor', onDipClick ? 'pointer' : 'default');

        if (onDipClick) {
          marker.on('click', () => onDipClick(dip));
        }

        // X marker
        marker.append('path')
          .attr('d', 'M -8,-8 L 8,8 M -8,8 L 8,-8')
          .attr('stroke', 'var(--health-critical)')
          .attr('stroke-width', 3)
          .attr('fill', 'none');

        // Circle background
        marker.append('circle')
          .attr('r', 12)
          .attr('fill', 'white')
          .attr('stroke', 'var(--health-critical)')
          .attr('stroke-width', 2)
          .attr('opacity', 0.8);

        // Value label
        marker.append('text')
          .attr('y', -15)
          .attr('text-anchor', 'middle')
          .attr('fill', 'var(--health-critical)')
          .attr('font-size', '11px')
          .attr('font-weight', 'bold')
          .text(`↓${dip.nadir} mg/dL`);
      });
    }

    // X-axis - with better spacing for 7-day view
    const timeExtent = xScale.domain();
    const timeDiff = timeExtent[1].getTime() - timeExtent[0].getTime();
    const daysDiff = timeDiff / (1000 * 60 * 60 * 24);

    // Create x-axis with fixed ticks for 24-hour views
    let xAxis;

    if (use24HourRange && daysDiff <= 1.5) {
      // For 24-hour daily views: ALWAYS show fixed times at 4-hour intervals
      const tickValues: Date[] = [];
      const dayStart = new Date(timeExtent[0]);
      dayStart.setHours(0, 0, 0, 0);

      // Generate ticks at 00:00, 04:00, 08:00, 12:00, 16:00, 20:00, 00:00 (24:00)
      for (let hour = 0; hour <= 24; hour += 4) {
        const tickDate = new Date(dayStart);
        tickDate.setHours(hour);
        tickValues.push(tickDate);
      }

      xAxis = d3.axisBottom(xScale)
        .tickValues(tickValues)
        .tickFormat(d => d3.timeFormat('%H:%M')(d as Date));
    } else {
      // Multi-day and week views: use dynamic tick intervals
      let tickInterval;
      if (daysDiff > 5) {
        tickInterval = d3.timeDay.every(1); // Show every day for week view
      } else if (daysDiff > 2) {
        tickInterval = d3.timeHour.every(12); // Show every 12 hours
      } else {
        tickInterval = d3.timeHour.every(6); // Show every 6 hours for single day
      }

      xAxis = d3.axisBottom(xScale)
        .ticks(tickInterval)
        .tickFormat(d => {
          const date = d as Date;
          if (daysDiff > 5) {
            return d3.timeFormat('%b %d')(date); // Oct 01
          } else {
            return d3.timeFormat('%H:%M')(date); // 14:00
          }
        });
    }

    svg.append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(xAxis)
      .selectAll('text')
      .style('font-size', '11px')
      .style('color', 'var(--gray-600)')
      .attr('transform', 'rotate(-45)')
      .style('text-anchor', 'end');

    // Y-axis
    const yAxis = d3.axisLeft(yScale)
      .ticks(6)
      .tickFormat(d => `${d}`);

    svg.append('g')
      .call(yAxis)
      .selectAll('text')
      .style('font-size', '12px')
      .style('color', 'var(--gray-700)');

    // Y-axis label
    svg.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('y', -40)
      .attr('x', -chartHeight / 2)
      .attr('text-anchor', 'middle')
      .style('font-size', '12px')
      .style('fill', 'var(--gray-700)')
      .text('Glucose (mg/dL)');

    // Grid lines
    svg.append('g')
      .attr('class', 'grid')
      .call(d3.axisLeft(yScale)
        .ticks(6)
        .tickSize(-width)
        .tickFormat(() => '')
      )
      .selectAll('line')
      .style('stroke', 'var(--chart-grid)')
      .style('stroke-opacity', 0.3);

    // Legend removed per user request

    // Create crosshair group
    const crosshairGroup = svg.append('g')
      .attr('class', 'crosshair')
      .style('display', 'none');

    const verticalLine = crosshairGroup.append('line')
      .attr('stroke', '#666')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3,3')
      .attr('y1', 0)
      .attr('y2', chartHeight);

    const focusCircle = crosshairGroup.append('circle')
      .attr('r', 5)
      .attr('fill', 'var(--chart-line)')
      .attr('stroke', '#fff')
      .attr('stroke-width', 2);

    // Helper function to get zone info
    const getZoneInfo = (value: number) => {
      if (value < GLUCOSE_THRESHOLDS.VERY_LOW) {
        return { zone: 'Critical Low', color: 'var(--health-severe)', description: 'Severe Low' };
      } else if (value < GLUCOSE_THRESHOLDS.LOW) {
        return { zone: 'TBR', color: 'var(--glucose-low)', description: 'Below Range' };
      } else if (value <= GLUCOSE_THRESHOLDS.HIGH) {
        return { zone: 'TIR', color: 'var(--glucose-normal)', description: 'In Range' };
      } else if (value <= GLUCOSE_THRESHOLDS.VERY_HIGH) {
        return { zone: 'TAR', color: 'var(--glucose-high)', description: 'Above Range' };
      } else {
        return { zone: 'Critical High', color: 'var(--health-critical)', description: 'Very High' };
      }
    };

    // Interactive overlay for tooltip
    svg.append('rect')
      .attr('class', 'overlay')
      .attr('width', width)
      .attr('height', chartHeight)
      .attr('fill', 'none')
      .attr('pointer-events', 'all')
      .style('cursor', 'crosshair')
      .on('mousemove', function(event) {
        const [mouseX] = d3.pointer(event);
        const xTime = xScale.invert(mouseX);

        // Find closest data point using bisector
        const bisect = d3.bisector((d: { time: Date; value: number }) => d.time).left;
        const index = bisect(data, xTime);
        const d0 = data[index - 1];
        const d1 = data[index];

        if (!d0 && !d1) return;

        const closest = !d1 ? d0 : !d0 ? d1 :
          xTime.getTime() - d0.time.getTime() > d1.time.getTime() - xTime.getTime() ? d1 : d0;

        // Update crosshair
        crosshairGroup.style('display', null);
        verticalLine.attr('x1', xScale(closest.time)).attr('x2', xScale(closest.time));
        focusCircle.attr('cx', xScale(closest.time)).attr('cy', yScale(closest.value));

        // Get zone info
        const zoneInfo = getZoneInfo(closest.value);

        // Calculate tooltip position in viewport coordinates for position: fixed
        const svgRect = svgRef.current!.getBoundingClientRect();
        const tooltipX = svgRect.left + xScale(closest.time) + margin.left;
        const tooltipY = svgRect.top + yScale(closest.value) + margin.top;

        // Update tooltip
        setTooltip({
          visible: true,
          x: tooltipX,
          y: tooltipY,
          data: {
            time: closest.time,
            value: closest.value,
            zone: zoneInfo.zone,
            zoneColor: zoneInfo.color
          }
        });
      })
      .on('mouseenter', function() {
        // Show crosshair when mouse enters
        crosshairGroup.style('display', null);
      })
      .on('mouseleave', function() {
        // Hide crosshair and tooltip when mouse leaves the chart area
        crosshairGroup.style('display', 'none');
        setTooltip({ visible: false, x: 0, y: 0, data: null });
      });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataHash, processedData, dips, onDipClick]);

  if (readings.length === 0) {
    return (
      <div className="glucose-curve-empty">
        <p>No glucose data available</p>
      </div>
    );
  }

  return (
    <div className="glucose-curve-container" ref={containerRef}>
      <svg
        ref={svgRef}
        className="glucose-curve"
        width="100%"
        height={height}
      />
      {tooltip.visible && tooltip.data && (
        <div
          className="glucose-curve-tooltip"
          style={{
            left: `${tooltip.x + 15}px`,
            top: `${tooltip.y - 60}px`,
          }}
        >
          <div className="tooltip-time">
            {format(tooltip.data.time, 'MMM dd, HH:mm')}
          </div>
          <div className="tooltip-value" style={{ color: tooltip.data.zoneColor }}>
            {tooltip.data.value.toFixed(0)} <span className="tooltip-unit">mg/dL</span>
          </div>
          <div className="tooltip-zone">
            {tooltip.data.zone}
          </div>
        </div>
      )}
    </div>
  );
}

export default GlucoseCurve;
