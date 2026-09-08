import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { GLUCOSE_THRESHOLDS } from '../utils/glucoseCalculations';
import type { AGPData } from '../services/healthMetricsApi';
import './AGPChart.css';

interface AGPChartProps {
  data: AGPData;
  height?: number;
  showTargetRange?: boolean;
}

function computeGMI(data: AGPData): number | null {
  if (!data.percentiles.median || data.percentiles.median.length === 0) return null;
  const meanGlucose = data.percentiles.median.reduce((a, b) => a + b, 0) / data.percentiles.median.length;
  return 3.31 + 0.02392 * meanGlucose;
}

/**
 * Ambulatory Glucose Profile (AGP) Chart
 * Shows median glucose with 25th-75th percentile (IQR) band and 10th-90th percentile outer band
 * Collapsed view of multiple days showing 24-hour patterns
 */
function AGPChart({ data, height = 300, showTargetRange = true }: AGPChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [tooltip, setTooltip] = useState<{
    visible: boolean;
    x: number;
    y: number;
    data: { hour: number; median: number; p25: number; p75: number; p10: number; p90: number } | null;
  }>({ visible: false, x: 0, y: 0, data: null });

  useEffect(() => {
    if (!svgRef.current || data.timePoints.length === 0) return;

    // Clear previous chart
    d3.select(svgRef.current).selectAll('*').remove();

    const margin = { top: 20, right: 100, bottom: 60, left: 50 };
    const width = svgRef.current.clientWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Scales
    const xScale = d3.scaleLinear()
      .domain([0, 24])
      .range([0, width]);

    const yScale = d3.scaleLinear()
      .domain([40, 300])
      .range([chartHeight, 0])
      .nice();

    // Clinical background zones (5-zone AGP standard per Danne et al., Diabetes Care 2017)
    if (showTargetRange) {
      // Very low zone: <54 mg/dL
      svg.append('rect')
        .attr('x', 0).attr('y', yScale(54))
        .attr('width', width)
        .attr('height', yScale(40) - yScale(54))
        .attr('fill', '#EF4444').attr('opacity', 0.07);

      // Low zone: 54–70 mg/dL
      svg.append('rect')
        .attr('x', 0).attr('y', yScale(GLUCOSE_THRESHOLDS.TARGET_LOW))
        .attr('width', width)
        .attr('height', yScale(54) - yScale(GLUCOSE_THRESHOLDS.TARGET_LOW))
        .attr('fill', '#F97316').attr('opacity', 0.06);

      // Target zone: 70–180 mg/dL
      svg.append('rect')
        .attr('x', 0).attr('y', yScale(GLUCOSE_THRESHOLDS.TARGET_HIGH))
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_THRESHOLDS.TARGET_LOW) - yScale(GLUCOSE_THRESHOLDS.TARGET_HIGH))
        .attr('fill', 'var(--health-optimal)').attr('opacity', 0.08);

      // High zone: 180–250 mg/dL
      svg.append('rect')
        .attr('x', 0).attr('y', yScale(250))
        .attr('width', width)
        .attr('height', yScale(GLUCOSE_THRESHOLDS.TARGET_HIGH) - yScale(250))
        .attr('fill', '#F97316').attr('opacity', 0.06);

      // Very high zone: >250 mg/dL
      svg.append('rect')
        .attr('x', 0).attr('y', yScale(300))
        .attr('width', width)
        .attr('height', yScale(250) - yScale(300))
        .attr('fill', '#EF4444').attr('opacity', 0.07);

      // Zone boundary lines
      const zoneBoundaries = [
        { value: 54, color: '#EF4444', label: 'Very Low' },
        { value: GLUCOSE_THRESHOLDS.TARGET_LOW, color: '#F97316', label: 'Low' },
        { value: GLUCOSE_THRESHOLDS.TARGET_HIGH, color: '#22C55E', label: 'Target High' },
        { value: 250, color: '#EF4444', label: 'Very High' },
      ];

      zoneBoundaries.forEach(({ value, color }) => {
        svg.append('line')
          .attr('x1', 0).attr('x2', width)
          .attr('y1', yScale(value)).attr('y2', yScale(value))
          .attr('stroke', color)
          .attr('stroke-width', value === GLUCOSE_THRESHOLDS.TARGET_LOW || value === GLUCOSE_THRESHOLDS.TARGET_HIGH ? 2 : 1.5)
          .attr('stroke-dasharray', value === 54 || value === 250 ? '5,3' : 'none')
          .attr('opacity', 0.7);
      });

      // Zone labels on right side
      const zoneLabels = [
        { value: 47, label: '<54 Very Low', color: '#EF4444' },
        { value: 62, label: '54–70 Low', color: '#F97316' },
        { value: 125, label: '70–180 Target', color: '#16A34A' },
        { value: 215, label: '180–250 High', color: '#F97316' },
        { value: 275, label: '>250 Very High', color: '#EF4444' },
      ];

      zoneLabels.forEach(({ value, label, color }) => {
        svg.append('text')
          .attr('x', width + 4)
          .attr('y', yScale(value) + 4)
          .style('font-size', '9px')
          .style('fill', color)
          .style('font-weight', '600')
          .text(label);
      });
    }

    // Create area generators
    const area10_90 = d3.area<number>()
      .x((_d, i) => xScale(data.timePoints[i]))
      .y0((_d, i) => yScale(data.percentiles.p10[i]))
      .y1((_d, i) => yScale(data.percentiles.p90[i]))
      .curve(d3.curveMonotoneX);

    const area25_75 = d3.area<number>()
      .x((_d, i) => xScale(data.timePoints[i]))
      .y0((_d, i) => yScale(data.percentiles.p25[i]))
      .y1((_d, i) => yScale(data.percentiles.p75[i]))
      .curve(d3.curveMonotoneX);

    // 10th-90th percentile band (lighter blue)
    svg.append('path')
      .datum(data.percentiles.median)
      .attr('class', 'agp-band-outer')
      .attr('fill', 'var(--primary-blue)')
      .attr('opacity', 0.2)
      .attr('d', area10_90);

    // 25th-75th percentile band (IQR - darker blue)
    svg.append('path')
      .datum(data.percentiles.median)
      .attr('class', 'agp-band-iqr')
      .attr('fill', 'var(--primary-blue)')
      .attr('opacity', 0.4)
      .attr('d', area25_75);

    // Median line
    const medianLine = d3.line<number>()
      .x((_d, i) => xScale(data.timePoints[i]))
      .y((_d, i) => yScale(data.percentiles.median[i]))
      .curve(d3.curveMonotoneX);

    svg.append('path')
      .datum(data.percentiles.median)
      .attr('class', 'agp-median-line')
      .attr('fill', 'none')
      .attr('stroke', 'var(--primary-dark)')
      .attr('stroke-width', 3)
      .attr('d', medianLine);

    // X-axis (hours)
    const xAxis = d3.axisBottom(xScale)
      .ticks(12)
      .tickFormat(d => {
        const hour = +d;
        if (hour === 0) return '12 AM';
        if (hour === 12) return '12 PM';
        if (hour < 12) return `${hour} AM`;
        return `${hour - 12} PM`;
      });

    svg.append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(xAxis)
      .selectAll('text')
      .style('font-size', '11px')
      .style('color', 'var(--gray-700)');

    // Time-of-day phase annotations (per AGP clinical reporting standard)
    const phases = [
      { start: 0, end: 6, label: 'Nocturnal', color: '#6366F1' },
      { start: 6, end: 12, label: 'Morning', color: '#F59E0B' },
      { start: 12, end: 18, label: 'Afternoon', color: '#3B82F6' },
      { start: 18, end: 24, label: 'Evening', color: '#8B5CF6' },
    ];

    const phaseGroup = svg.append('g').attr('transform', `translate(0,${chartHeight + 22})`);

    phases.forEach(({ start, end, label, color }) => {
      const x = xScale(start);
      const w = xScale(end) - xScale(start);

      phaseGroup.append('rect')
        .attr('x', x).attr('y', 0)
        .attr('width', w).attr('height', 14)
        .attr('fill', color).attr('opacity', 0.15)
        .attr('rx', 2);

      phaseGroup.append('text')
        .attr('x', x + w / 2).attr('y', 10)
        .attr('text-anchor', 'middle')
        .style('font-size', '10px')
        .style('font-weight', '600')
        .style('fill', color)
        .text(label);
    });

    // Y-axis
    const yAxis = d3.axisLeft(yScale)
      .ticks(8)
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
        .ticks(8)
        .tickSize(-width)
        .tickFormat(() => '')
      )
      .selectAll('line')
      .style('stroke', 'var(--chart-grid)')
      .style('stroke-opacity', 0.3);

    // Legend
    const legend = svg.append('g')
      .attr('class', 'agp-legend')
      .attr('transform', `translate(${width - 200}, 10)`);

    const legendData = [
      { label: 'Median', color: 'var(--primary-dark)', type: 'line' },
      { label: '25th-75th %ile (IQR)', color: 'var(--primary-blue)', opacity: 0.4, type: 'rect' },
      { label: '10th-90th %ile', color: 'var(--primary-blue)', opacity: 0.2, type: 'rect' }
    ];

    legendData.forEach((item, i) => {
      const legendRow = legend.append('g')
        .attr('transform', `translate(0, ${i * 20})`);

      if (item.type === 'line') {
        legendRow.append('line')
          .attr('x1', 0)
          .attr('x2', 20)
          .attr('y1', 5)
          .attr('y2', 5)
          .attr('stroke', item.color)
          .attr('stroke-width', 3);
      } else {
        legendRow.append('rect')
          .attr('width', 20)
          .attr('height', 10)
          .attr('fill', item.color)
          .attr('opacity', item.opacity || 1);
      }

      legendRow.append('text')
        .attr('x', 25)
        .attr('y', 9)
        .style('font-size', '11px')
        .style('fill', 'var(--gray-700)')
        .text(item.label);
    });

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

    // Focus circles for each metric with value labels
    const focusMedian = crosshairGroup.append('circle')
      .attr('r', 6)
      .attr('fill', 'var(--primary-dark)')
      .attr('stroke', '#fff')
      .attr('stroke-width', 2);

    const focusP90 = crosshairGroup.append('circle')
      .attr('r', 5)
      .attr('fill', 'var(--primary-blue)')
      .attr('stroke', '#fff')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.5);

    const focusP75 = crosshairGroup.append('circle')
      .attr('r', 5)
      .attr('fill', 'var(--primary-blue)')
      .attr('stroke', '#fff')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.7);

    const focusP25 = crosshairGroup.append('circle')
      .attr('r', 5)
      .attr('fill', 'var(--primary-blue)')
      .attr('stroke', '#fff')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.7);

    const focusP10 = crosshairGroup.append('circle')
      .attr('r', 5)
      .attr('fill', 'var(--primary-blue)')
      .attr('stroke', '#fff')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.5);

    // Create label groups with backgrounds for each percentile
    const createLabelGroup = (name: string, color: string, isBold: boolean = false) => {
      const group = crosshairGroup.append('g').attr('class', `label-group-${name}`);

      // Connector line from circle to label
      group.append('line')
        .attr('class', 'label-connector')
        .attr('stroke', color)
        .attr('stroke-width', 1)
        .attr('opacity', 0.4)
        .attr('stroke-dasharray', '2,2');

      // Background rectangle
      group.append('rect')
        .attr('class', 'label-bg')
        .attr('rx', 3)
        .attr('ry', 3)
        .attr('fill', 'white')
        .attr('stroke', color)
        .attr('stroke-width', 1)
        .attr('opacity', 0.95);

      // Text
      group.append('text')
        .attr('class', 'label-text')
        .style('font-size', isBold ? '11px' : '10px')
        .style('font-weight', isBold ? '600' : '500')
        .style('fill', color)
        .attr('text-anchor', 'start');

      return group;
    };

    const labelGroupP90 = createLabelGroup('p90', '#6B7280');
    const labelGroupP75 = createLabelGroup('p75', '#3B82F6');
    const labelGroupMedian = createLabelGroup('median', '#1E40AF', true);
    const labelGroupP25 = createLabelGroup('p25', '#3B82F6');
    const labelGroupP10 = createLabelGroup('p10', '#6B7280');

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
        const hour = xScale.invert(mouseX);

        // Find closest time point
        const bisect = d3.bisector((d: number) => d).left;
        const index = bisect(data.timePoints, hour);
        const i0 = Math.max(0, index - 1);
        const i1 = Math.min(data.timePoints.length - 1, index);

        // Choose closer index
        const closestIndex = hour - data.timePoints[i0] < data.timePoints[i1] - hour ? i0 : i1;
        const closestHour = data.timePoints[closestIndex];

        // Update crosshair
        crosshairGroup.style('display', null);
        const xPos = xScale(closestHour);
        verticalLine.attr('x1', xPos).attr('x2', xPos);

        // Update all circles and labels
        const medianY = yScale(data.percentiles.median[closestIndex]);
        const p90Y = yScale(data.percentiles.p90[closestIndex]);
        const p75Y = yScale(data.percentiles.p75[closestIndex]);
        const p25Y = yScale(data.percentiles.p25[closestIndex]);
        const p10Y = yScale(data.percentiles.p10[closestIndex]);

        focusMedian.attr('cx', xPos).attr('cy', medianY);
        focusP90.attr('cx', xPos).attr('cy', p90Y);
        focusP75.attr('cx', xPos).attr('cy', p75Y);
        focusP25.attr('cx', xPos).attr('cy', p25Y);
        focusP10.attr('cx', xPos).attr('cy', p10Y);

        // Position label groups to the right of circles with collision detection
        const labelOffset = 12;
        const minLabelGap = 20; // Minimum pixels between labels

        // Store label positions for collision detection
        interface LabelPosition {
          group: any;
          x: number;
          y: number;
          label: string;
          value: number;
          priority: number; // Higher priority labels stay in place
        }

        const labels: LabelPosition[] = [
          { group: labelGroupMedian, x: xPos, y: medianY, label: 'Median', value: data.percentiles.median[closestIndex], priority: 5 },
          { group: labelGroupP75, x: xPos, y: p75Y, label: 'p75', value: data.percentiles.p75[closestIndex], priority: 4 },
          { group: labelGroupP25, x: xPos, y: p25Y, label: 'p25', value: data.percentiles.p25[closestIndex], priority: 3 },
          { group: labelGroupP90, x: xPos, y: p90Y, label: 'p90', value: data.percentiles.p90[closestIndex], priority: 2 },
          { group: labelGroupP10, x: xPos, y: p10Y, label: 'p10', value: data.percentiles.p10[closestIndex], priority: 1 }
        ];

        // Sort by y position (top to bottom)
        labels.sort((a, b) => a.y - b.y);

        // Adjust positions to avoid overlap
        const adjustedPositions: number[] = labels.map(l => l.y);

        for (let i = 1; i < adjustedPositions.length; i++) {
          if (adjustedPositions[i] - adjustedPositions[i - 1] < minLabelGap) {
            adjustedPositions[i] = adjustedPositions[i - 1] + minLabelGap;
          }
        }

        // Second pass: push down from bottom if needed
        for (let i = adjustedPositions.length - 2; i >= 0; i--) {
          if (adjustedPositions[i + 1] - adjustedPositions[i] < minLabelGap) {
            adjustedPositions[i] = adjustedPositions[i + 1] - minLabelGap;
          }
        }

        const updateLabelGroup = (
          group: any,
          x: number,
          y: number,
          originalY: number,
          label: string,
          value: number
        ) => {
          const text = `${label}: ${value.toFixed(0)}`;
          const textElement = group.select('.label-text');
          textElement
            .attr('x', x + labelOffset + 4)
            .attr('y', y + 4)
            .text(text);

          // Get text dimensions for background
          const bbox = (textElement.node() as any).getBBox();
          group.select('.label-bg')
            .attr('x', x + labelOffset)
            .attr('y', y - bbox.height / 2 - 2)
            .attr('width', bbox.width + 8)
            .attr('height', bbox.height + 4);

          // Update connector line from circle to label
          // Only show connector if label was moved from original position
          const connector = group.select('.label-connector');
          if (Math.abs(y - originalY) > 2) {
            connector
              .attr('x1', x + 7)
              .attr('y1', originalY)
              .attr('x2', x + labelOffset)
              .attr('y2', y)
              .attr('opacity', 0.4);
          } else {
            connector.attr('opacity', 0);
          }

          group.attr('transform', `translate(0, 0)`);
        };

        // Update labels with adjusted positions
        labels.forEach((labelInfo, idx) => {
          updateLabelGroup(
            labelInfo.group,
            labelInfo.x,
            adjustedPositions[idx],
            labelInfo.y, // original Y position
            labelInfo.label,
            labelInfo.value
          );
        });

        // Update tooltip
        setTooltip({
          visible: true,
          x: event.pageX,
          y: event.pageY,
          data: {
            hour: closestHour,
            median: data.percentiles.median[closestIndex],
            p25: data.percentiles.p25[closestIndex],
            p75: data.percentiles.p75[closestIndex],
            p10: data.percentiles.p10[closestIndex],
            p90: data.percentiles.p90[closestIndex]
          }
        });
      })
      .on('mouseout', function() {
        crosshairGroup.style('display', 'none');
        setTooltip({ visible: false, x: 0, y: 0, data: null });
      });

  }, [data, height, showTargetRange]);

  if (data.timePoints.length === 0) {
    return (
      <div className="agp-chart-empty">
        <p>No AGP data available</p>
      </div>
    );
  }

  // Format hour for display
  const formatHour = (hour: number) => {
    if (hour === 0) return '12 AM';
    if (hour === 12) return '12 PM';
    if (hour < 12) return `${hour} AM`;
    return `${hour - 12} PM`;
  };

  const gmi = computeGMI(data);

  return (
    <div className="agp-chart-container">
      <div className="agp-chart-header">
        <div className="agp-header-top">
          <div>
            <h3>Ambulatory Glucose Profile (AGP)</h3>
            <p className="agp-description">
              24-hour glucose pattern showing median (dark line) and percentile ranges
            </p>
          </div>
          {gmi !== null && (
            <div className="agp-gmi-badge">
              <span className="agp-gmi-label">GMI</span>
              <span className="agp-gmi-value">{gmi.toFixed(1)}%</span>
              <span className="agp-gmi-sub">est. HbA1c</span>
            </div>
          )}
        </div>
        {data.stats.daysOfData > 0 && (
          <p className="agp-data-quality">
            Based on {data.stats.daysOfData} days of CGM data ({data.stats.totalReadings.toLocaleString()} readings)
          </p>
        )}
      </div>
      <svg
        ref={svgRef}
        className="agp-chart"
        width="100%"
        height={height}
      />
      {tooltip.visible && tooltip.data && (
        <div
          className="agp-chart-tooltip"
          style={{
            left: tooltip.x + 10,
            top: tooltip.y - 100,
          }}
        >
          <div className="tooltip-time">
            {formatHour(tooltip.data.hour)}
          </div>
          <div className="tooltip-values">
            <div className="tooltip-row tooltip-row-median">
              <span className="tooltip-label">Median:</span>
              <span className="tooltip-value">{tooltip.data.median.toFixed(0)} mg/dL</span>
            </div>
            <div className="tooltip-row">
              <span className="tooltip-label">75th %ile:</span>
              <span className="tooltip-value">{tooltip.data.p75.toFixed(0)} mg/dL</span>
            </div>
            <div className="tooltip-row">
              <span className="tooltip-label">25th %ile:</span>
              <span className="tooltip-value">{tooltip.data.p25.toFixed(0)} mg/dL</span>
            </div>
            <div className="tooltip-row tooltip-row-light">
              <span className="tooltip-label">90th %ile:</span>
              <span className="tooltip-value">{tooltip.data.p90.toFixed(0)} mg/dL</span>
            </div>
            <div className="tooltip-row tooltip-row-light">
              <span className="tooltip-label">10th %ile:</span>
              <span className="tooltip-value">{tooltip.data.p10.toFixed(0)} mg/dL</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Memoize component to prevent unnecessary D3 re-renders
export default React.memo(AGPChart, (prevProps, nextProps) => {
  return (
    prevProps.data === nextProps.data &&
    prevProps.height === nextProps.height &&
    prevProps.showTargetRange === nextProps.showTargetRange
  );
});
