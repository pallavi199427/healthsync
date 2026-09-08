import { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import { format } from 'date-fns';
import type { ChartDataPoint, ChartSeries } from '../../types/healthMetrics';

interface TimeSeriesChartProps {
  data: ChartDataPoint[];
  series: ChartSeries[];
  height?: number;
  showGrid?: boolean;
  xAxisLabel?: string;
  yAxisLabel?: string;
  showLegend?: boolean;
  legendPosition?: 'top-right' | 'top-left' | 'bottom';
}

/**
 * Reusable D3-based time series chart component.
 * Supports multiple series with customizable colors and styles.
 */
export function TimeSeriesChart({
  data,
  series,
  height = 300,
  showGrid = true,
  xAxisLabel,
  yAxisLabel,
  showLegend = true,
  legendPosition = 'top-right',
}: TimeSeriesChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{
    visible: boolean;
    x: number;
    y: number;
    content: string;
  }>({ visible: false, x: 0, y: 0, content: '' });

  // Memoize parsed data to avoid re-parsing on every render
  const parsedData = useMemo(() => {
    const parseTime = (timestamp: string) => new Date(timestamp);
    return data.map((d) => ({
      ...d,
      parsedTimestamp: parseTime(d.timestamp),
    })) as Array<ChartDataPoint & { parsedTimestamp: Date }>;
  }, [data]);

  // Memoize data hash to skip re-renders when data content hasn't changed
  const dataHash = useMemo(() => {
    return JSON.stringify({ data, series, height, showGrid, showLegend, legendPosition });
  }, [data, series, height, showGrid, showLegend, legendPosition]);

  useEffect(() => {
    if (!svgRef.current || !containerRef.current || data.length === 0) return;

    const container = containerRef.current;
    const containerWidth = container.clientWidth;

    // Clear previous content
    d3.select(svgRef.current).selectAll('*').remove();

    // Set up dimensions
    const margin = { top: 20, right: 30, bottom: 50, left: 60 };
    const width = containerWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3
      .select(svgRef.current)
      .attr('width', containerWidth)
      .attr('height', height);

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Set up scales (using memoized parsedData)
    const xScale = d3
      .scaleTime()
      .domain(d3.extent(parsedData, (d) => d.parsedTimestamp) as [Date, Date])
      .range([0, width]);

    // Get all values from all series to determine y domain
    const allValues: number[] = [];
    series.forEach((s) => {
      parsedData.forEach((d) => {
        const value = d[s.dataKey];
        if (value !== null && value !== undefined && !isNaN(Number(value))) {
          allValues.push(Number(value));
        }
      });
    });

    const yScale = d3
      .scaleLinear()
      .domain([
        Math.min(...allValues) * 0.95,
        Math.max(...allValues) * 1.05,
      ])
      .range([chartHeight, 0])
      .nice();

    // Add grid lines
    if (showGrid) {
      g.append('g')
        .attr('class', 'grid')
        .attr('opacity', 0.1)
        .call(
          d3
            .axisLeft(yScale)
            .tickSize(-width)
            .tickFormat(() => '')
        );
    }

    // Add X axis
    const xAxis = g
      .append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(
        d3
          .axisBottom(xScale)
          .ticks(6)
          .tickFormat((d) => format(d as Date, 'HH:mm'))
      );

    xAxis.selectAll('text').style('font-size', '12px');

    // Add Y axis
    const yAxis = g.append('g').call(d3.axisLeft(yScale));
    yAxis.selectAll('text').style('font-size', '12px');

    // Add axis labels
    if (xAxisLabel) {
      svg
        .append('text')
        .attr('text-anchor', 'middle')
        .attr('x', containerWidth / 2)
        .attr('y', height - 5)
        .style('font-size', '12px')
        .style('fill', '#6b7280')
        .text(xAxisLabel);
    }

    if (yAxisLabel) {
      svg
        .append('text')
        .attr('text-anchor', 'middle')
        .attr('transform', 'rotate(-90)')
        .attr('x', -height / 2)
        .attr('y', 15)
        .style('font-size', '12px')
        .style('fill', '#6b7280')
        .text(yAxisLabel);
    }

    // Draw series
    series.forEach((s) => {
      const lineData = parsedData.filter(
        (d) => d[s.dataKey] !== null && d[s.dataKey] !== undefined
      );

      if (s.type === 'area') {
        // Draw area
        const area = d3
          .area<any>()
          .x((d) => xScale(d.parsedTimestamp))
          .y0(chartHeight)
          .y1((d) => yScale(d[s.dataKey]))
          .curve(d3.curveMonotoneX);

        g.append('path')
          .datum(lineData)
          .attr('fill', s.color)
          .attr('opacity', 0.2)
          .attr('d', area);
      }

      // Draw line
      const line = d3
        .line<any>()
        .x((d) => xScale(d.parsedTimestamp))
        .y((d) => yScale(d[s.dataKey]))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(lineData)
        .attr('fill', 'none')
        .attr('stroke', s.color)
        .attr('stroke-width', s.strokeWidth || 2)
        .attr('d', line);

      // Add data points
      g.selectAll(`.dot-${s.dataKey}`)
        .data(lineData)
        .enter()
        .append('circle')
        .attr('class', `dot-${s.dataKey}`)
        .attr('cx', (d) => xScale(d.parsedTimestamp))
        .attr('cy', (d) => yScale(d[s.dataKey]))
        .attr('r', 5)
        .attr('fill', s.color)
        .attr('stroke', 'white')
        .attr('stroke-width', 2)
        .style('cursor', 'pointer')
        .style('opacity', 1)
        .on('mouseenter', function (_event, d) {
          d3.select(this)
            .attr('r', 8)
            .style('opacity', 1)
            .raise();
          const timeStr = format(d.parsedTimestamp, 'MMM dd, yyyy HH:mm:ss');
          const value = Number(d[s.dataKey]);
          // Format based on the value magnitude
          let valueStr: string;
          if (Math.abs(value) >= 100) {
            valueStr = value.toFixed(1); // e.g., BP: 120.0
          } else if (Math.abs(value) >= 10) {
            valueStr = value.toFixed(2); // e.g., SpO2: 98.50%
          } else {
            valueStr = value.toFixed(3); // e.g., HRV: 45.234 ms
          }

          // Get the position of the data point relative to the container
          const rect = container.getBoundingClientRect();
          const cx = xScale(d.parsedTimestamp) + margin.left;
          const cy = yScale(d[s.dataKey]) + margin.top;

          setTooltip({
            visible: true,
            x: rect.left + cx,
            y: rect.top + cy,
            content: `${s.name}: ${valueStr}${yAxisLabel ? ' ' + yAxisLabel : ''}\n${timeStr}`,
          });
        })
        .on('mouseleave', function () {
          d3.select(this)
            .attr('r', 5)
            .style('opacity', 1);
          setTooltip((prev) => ({ ...prev, visible: false }));
        });
    });

    // Add legend if enabled and there are multiple series or showLegend is true
    if (showLegend && series.length > 0) {
      let legendX = 0;
      let legendY = 0;

      // Calculate legend position
      if (legendPosition === 'top-right') {
        legendX = width - 20;
        legendY = -10;
      } else if (legendPosition === 'top-left') {
        legendX = 10;
        legendY = -10;
      } else if (legendPosition === 'bottom') {
        legendX = width / 2 - (series.length * 80) / 2;
        legendY = chartHeight + 40;
      }

      const legend = g
        .append('g')
        .attr('class', 'legend')
        .attr('transform', `translate(${legendX}, ${legendY})`);

      series.forEach((s, i) => {
        const legendItem = legend
          .append('g')
          .attr('class', `legend-item-${s.dataKey}`)
          .attr('transform', () => {
            if (legendPosition === 'bottom') {
              return `translate(${i * 100}, 0)`;
            } else {
              return `translate(${legendPosition === 'top-right' ? -(i * 100) - 80 : i * 100}, 0)`;
            }
          })
          .style('cursor', 'pointer');

        // Legend color box
        legendItem
          .append('rect')
          .attr('width', 12)
          .attr('height', 12)
          .attr('fill', s.color)
          .attr('rx', 2);

        // Legend text
        legendItem
          .append('text')
          .attr('x', 18)
          .attr('y', 10)
          .style('font-size', '11px')
          .style('font-weight', '600')
          .style('fill', '#374151')
          .text(s.name);

        // Interactive hover behavior
        legendItem
          .on('mouseenter', function () {
            // Highlight the corresponding line
            g.selectAll('path')
              .filter(function () {
                const path = d3.select(this);
                return (
                  path.attr('stroke') === s.color &&
                  path.attr('fill') === 'none'
                );
              })
              .attr('stroke-width', (s.strokeWidth || 2) + 1)
              .attr('opacity', 1);

            // Dim other series
            series.forEach((otherSeries) => {
              if (otherSeries.dataKey !== s.dataKey) {
                g.selectAll('path')
                  .filter(function () {
                    const path = d3.select(this);
                    return (
                      path.attr('stroke') === otherSeries.color ||
                      path.attr('fill') === otherSeries.color
                    );
                  })
                  .attr('opacity', 0.3);

                g.selectAll(`.dot-${otherSeries.dataKey}`).attr('opacity', 0.3);
              }
            });

            // Highlight legend item
            d3.select(this).select('text').style('font-weight', '700');
          })
          .on('mouseleave', function () {
            // Reset all series to normal
            g.selectAll('path')
              .attr('stroke-width', function () {
                const stroke = d3.select(this).attr('stroke');
                const matchingSeries = series.find((s) => s.color === stroke);
                return matchingSeries?.strokeWidth || 2;
              })
              .attr('opacity', function () {
                const fill = d3.select(this).attr('fill');
                return fill !== 'none' ? 0.2 : 1;
              });

            g.selectAll('circle').attr('opacity', 1);

            // Reset legend item
            d3.select(this).select('text').style('font-weight', '600');
          });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataHash, parsedData, xAxisLabel, yAxisLabel]);

  if (data.length === 0) {
    return (
      <div className="empty-chart">
        <p>No data available for this time period</p>
        <style>{`
          .empty-chart {
            display: flex;
            align-items: center;
            justify-content: center;
            height: ${height}px;
            color: #9ca3af;
            font-size: 14px;
          }
        `}</style>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="timeseries-chart-container">
      <svg ref={svgRef}></svg>

      {tooltip.visible && (
        <div
          className="chart-tooltip"
          style={{
            left: tooltip.x + 10,
            top: tooltip.y - 10,
          }}
        >
          {tooltip.content.split('\n').map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}

      <style>{`
        .timeseries-chart-container {
          width: 100%;
          position: relative;
        }

        .chart-tooltip {
          position: fixed;
          background: linear-gradient(135deg, rgba(30, 41, 59, 0.98), rgba(15, 23, 42, 0.98));
          color: white;
          padding: 14px 18px;
          border-radius: 12px;
          font-size: 14px;
          font-weight: 500;
          pointer-events: none;
          z-index: 99999;
          white-space: pre-line;
          line-height: 1.8;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.1);
          border: 1px solid rgba(255, 255, 255, 0.15);
          max-width: 320px;
          backdrop-filter: blur(10px);
          transform: translate(-50%, -110%);
          animation: tooltipFadeIn 0.2s ease-out;
        }

        @keyframes tooltipFadeIn {
          from {
            opacity: 0;
            transform: translate(-50%, -110%) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translate(-50%, -110%) scale(1);
          }
        }

        .chart-tooltip div:first-child {
          font-weight: 700;
          margin-bottom: 6px;
          font-size: 15px;
          color: #fff;
        }

        .chart-tooltip div:last-child {
          font-size: 12px;
          color: rgba(255, 255, 255, 0.75);
          font-weight: 400;
        }

        .timeseries-chart-container svg {
          display: block;
        }
      `}</style>
    </div>
  );
}
