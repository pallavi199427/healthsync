import { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import './DrillDownChart.css';

export interface ChartDataPoint {
  label: string;
  value: number;
  tbr?: number;
  tir?: number;
  tar?: number;
  metadata?: any; // Additional data for click handling
}

interface DrillDownChartProps {
  data: ChartDataPoint[];
  title: string;
  yAxisLabel: string;
  height?: number;
  color?: string;
  showStacked?: boolean; // Show stacked TBR/TIR/TAR bars
  onBarClick?: (dataPoint: ChartDataPoint) => void;
}

function DrillDownChart({
  data,
  title: _title,
  yAxisLabel,
  height = 300,
  color = '#3B82F6',
  showStacked = false,
  onBarClick
}: DrillDownChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current || data.length === 0) return;

    // Clear previous chart
    d3.select(svgRef.current).selectAll('*').remove();

    const margin = { top: 20, right: 30, bottom: 60, left: 60 };
    const width = svgRef.current.clientWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Scales - VERTICAL BARS: labels on X-axis, values on Y-axis
    const xScale = d3.scaleBand()
      .domain(data.map(d => d.label))
      .range([0, width])
      .padding(0.2);

    // For stacked bars, always use 0-100 range; otherwise use data max
    const maxValue = showStacked ? 100 : (d3.max(data, d => d.value) || 0);
    const yScale = d3.scaleLinear()
      .domain([0, showStacked ? 100 : maxValue * 1.1]) // Add 10% padding for non-stacked
      .range([chartHeight, 0])
      .nice();

    // X-axis (labels - time/week/day)
    const xAxis = d3.axisBottom(xScale);
    svg.append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(xAxis)
      .selectAll('text')
      .style('font-size', '12px')
      .style('color', 'var(--gray-700)')
      .attr('transform', 'rotate(-45)')
      .style('text-anchor', 'end');

    // Y-axis (values)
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
      .attr('y', -50)
      .attr('x', -chartHeight / 2)
      .attr('text-anchor', 'middle')
      .style('font-size', '12px')
      .style('fill', 'var(--gray-700)')
      .text(yAxisLabel);

    // Grid lines
    svg.append('g')
      .attr('class', 'grid')
      .call(d3.axisLeft(yScale)
        .ticks(6)
        .tickSize(-width)
        .tickFormat(() => '')
      )
      .selectAll('line')
      .style('stroke', 'var(--gray-300)')
      .style('stroke-opacity', 0.5);

    // Tooltip
    const tooltip = d3.select('body')
      .selectAll('.chart-tooltip')
      .data([null])
      .join('div')
      .attr('class', 'chart-tooltip')
      .style('position', 'absolute')
      .style('visibility', 'hidden')
      .style('background', 'rgba(0, 0, 0, 0.9)')
      .style('color', '#fff')
      .style('padding', '12px 16px')
      .style('border-radius', '8px')
      .style('font-size', '13px')
      .style('font-weight', '500')
      .style('pointer-events', 'none')
      .style('z-index', '10000')
      .style('box-shadow', '0 4px 12px rgba(0,0,0,0.3)')
      .style('line-height', '1.6');

    if (showStacked) {
      // Stacked bars for TBR/TIR/TAR with high-contrast colors
      const colors = {
        tbr: '#DC2626',   // bright red (better contrast)
        tir: '#10B981',   // green
        tar: '#F97316'    // bright orange (better contrast)
      };

      const labels = {
        tbr: 'Time Below Range',
        tir: 'Time In Range',
        tar: 'Time Above Range'
      };

      // Create a group for each bar
      const barGroups = svg.selectAll('.bar-group')
        .data(data)
        .enter()
        .append('g')
        .attr('class', 'bar-group')
        .attr('transform', d => `translate(${xScale(d.label) || 0}, 0)`)
        .style('cursor', onBarClick ? 'pointer' : 'default')
        .on('click', function(_event, d) {
          if (onBarClick) {
            onBarClick(d);
          }
        });

      // TBR segment (bottom)
      barGroups.append('rect')
        .attr('class', 'bar-segment tbr')
        .attr('y', d => yScale(d.tbr || 0))
        .attr('width', xScale.bandwidth())
        .attr('height', d => chartHeight - yScale(d.tbr || 0))
        .attr('fill', colors.tbr)
        .attr('stroke', '#fff')
        .attr('stroke-width', 1)
        .attr('rx', 4)
        .on('mouseover', function(_event, d) {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', d3.color(colors.tbr)?.brighter(0.3)?.toString() || colors.tbr);

          tooltip
            .style('visibility', 'visible')
            .html(`<div style="font-weight: 600; margin-bottom: 4px;">${d.label}</div>
                   <div style="color: ${colors.tbr}; font-weight: 700;">${labels.tbr}: ${d.tbr}%</div>`);
        })
        .on('mousemove', function(event) {
          tooltip
            .style('top', (event.pageY - 60) + 'px')
            .style('left', (event.pageX - 70) + 'px');
        })
        .on('mouseout', function() {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', colors.tbr);
          tooltip.style('visibility', 'hidden');
        });

      // TIR segment (middle)
      barGroups.append('rect')
        .attr('class', 'bar-segment tir')
        .attr('y', d => yScale((d.tbr || 0) + (d.tir || 0)))
        .attr('width', xScale.bandwidth())
        .attr('height', d => chartHeight - yScale(d.tir || 0) - (chartHeight - yScale(d.tbr || 0)))
        .attr('fill', colors.tir)
        .attr('stroke', '#fff')
        .attr('stroke-width', 1)
        .on('mouseover', function(_event, d) {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', d3.color(colors.tir)?.brighter(0.3)?.toString() || colors.tir);

          tooltip
            .style('visibility', 'visible')
            .html(`<div style="font-weight: 600; margin-bottom: 4px;">${d.label}</div>
                   <div style="color: ${colors.tir}; font-weight: 700;">${labels.tir}: ${d.tir}%</div>`);
        })
        .on('mousemove', function(event) {
          tooltip
            .style('top', (event.pageY - 60) + 'px')
            .style('left', (event.pageX - 70) + 'px');
        })
        .on('mouseout', function() {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', colors.tir);
          tooltip.style('visibility', 'hidden');
        });

      // TAR segment (top)
      barGroups.append('rect')
        .attr('class', 'bar-segment tar')
        .attr('y', d => yScale((d.tbr || 0) + (d.tir || 0) + (d.tar || 0)))
        .attr('width', xScale.bandwidth())
        .attr('height', d => chartHeight - yScale(d.tar || 0) - (chartHeight - yScale((d.tbr || 0) + (d.tir || 0))))
        .attr('fill', colors.tar)
        .attr('stroke', '#fff')
        .attr('stroke-width', 1)
        .attr('rx', 4)
        .on('mouseover', function(_event, d) {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', d3.color(colors.tar)?.brighter(0.3)?.toString() || colors.tar);

          tooltip
            .style('visibility', 'visible')
            .html(`<div style="font-weight: 600; margin-bottom: 4px;">${d.label}</div>
                   <div style="color: ${colors.tar}; font-weight: 700;">${labels.tar}: ${d.tar}%</div>`);
        })
        .on('mousemove', function(event) {
          tooltip
            .style('top', (event.pageY - 60) + 'px')
            .style('left', (event.pageX - 70) + 'px');
        })
        .on('mouseout', function() {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', colors.tar);
          tooltip.style('visibility', 'hidden');
        });

      // Add a legend for stacked bars
      const legend = svg.append('g')
        .attr('class', 'legend')
        .attr('transform', `translate(${width - 200}, -10)`);

      const legendItems = [
        { label: 'TBR', color: colors.tbr },
        { label: 'TIR', color: colors.tir },
        { label: 'TAR', color: colors.tar }
      ];

      legendItems.forEach((item, i) => {
        const legendItem = legend.append('g')
          .attr('transform', `translate(${i * 65}, 0)`);

        legendItem.append('rect')
          .attr('width', 12)
          .attr('height', 12)
          .attr('fill', item.color)
          .attr('rx', 2);

        legendItem.append('text')
          .attr('x', 18)
          .attr('y', 10)
          .style('font-size', '11px')
          .style('font-weight', '600')
          .style('fill', 'var(--gray-700)')
          .text(item.label);
      });

    } else {
      // Single bars (original behavior) with tooltips
      svg.selectAll('.bar')
        .data(data)
        .enter()
        .append('rect')
        .attr('class', 'bar')
        .attr('x', d => xScale(d.label) || 0)
        .attr('y', d => yScale(d.value))
        .attr('width', xScale.bandwidth())
        .attr('height', d => chartHeight - yScale(d.value))
        .attr('fill', color)
        .attr('rx', 4)
        .style('cursor', onBarClick ? 'pointer' : 'default')
        .on('mouseover', function(_event, d) {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', d3.color(color)?.darker(0.3)?.toString() || color);

          tooltip
            .style('visibility', 'visible')
            .html(`<div style="font-weight: 600; margin-bottom: 4px;">${d.label}</div>
                   <div style="font-weight: 700; font-size: 16px;">${d.value}</div>
                   <div style="font-size: 11px; opacity: 0.8;">Click to view details</div>`);
        })
        .on('mousemove', function(event) {
          tooltip
            .style('top', (event.pageY - 80) + 'px')
            .style('left', (event.pageX - 70) + 'px');
        })
        .on('mouseout', function() {
          d3.select(this)
            .transition()
            .duration(200)
            .attr('fill', color);
          tooltip.style('visibility', 'hidden');
        })
        .on('click', function(_event, d) {
          if (onBarClick) {
            onBarClick(d);
          }
        });

      // Value labels on top of bars (only for non-stacked)
      svg.selectAll('.value-label')
        .data(data)
        .enter()
        .append('text')
        .attr('class', 'value-label')
        .attr('x', d => (xScale(d.label) || 0) + xScale.bandwidth() / 2)
        .attr('y', d => yScale(d.value) - 8)
        .attr('text-anchor', 'middle')
        .style('font-size', '12px')
        .style('font-weight', '700')
        .style('fill', 'var(--gray-900)')
        .text(d => d.value);
    }

  }, [data, height, color, showStacked, onBarClick, yAxisLabel]);

  return (
    <div className="drill-down-chart">
      <svg
        ref={svgRef}
        className="chart-svg"
        width="100%"
        height={height}
      />
    </div>
  );
}

export default DrillDownChart;
