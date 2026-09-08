import { useState, useRef, useEffect } from 'react';
import * as d3 from 'd3';
import { format, parseISO } from 'date-fns';
import type { GlucoseMetricsData } from '../services/healthMetricsApi';
import './GlucoseMetricsChart.css';

interface GlucoseMetricsChartProps {
  data: GlucoseMetricsData;
  metricType: 'timeInRange' | 'glucoseDips' | 'averageGlucose' | 'nauc' | 'mealSpikes' | 'cv';
  height?: number;
  color?: string;
}

type ViewLevel = 'daily' | 'details';

function GlucoseMetricsChart({
  data,
  metricType,
  height = 300,
  color = '#3B82F6'
}: GlucoseMetricsChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [viewLevel, setViewLevel] = useState<ViewLevel>('daily');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Get chart data based on metric type and view level
  const getChartData = () => {
    if (viewLevel === 'daily') {
      return getDailyData();
    } else {
      return getDetailsData();
    }
  };

  const getDailyData = () => {
    switch (metricType) {
      case 'timeInRange':
        return data.timeInRange.daily.map(d => ({
          date: d.date,
          label: format(parseISO(d.date), 'MMM dd'),
          value: d.tir,
          tbr: d.tbr,
          tar: d.tar,
          metadata: d
        }));

      case 'glucoseDips':
        return data.glucoseDips.daily.map(d => ({
          date: d.date,
          label: format(parseISO(d.date), 'MMM dd'),
          value: d.totalDips,
          dayDips: d.dayDips,
          nightDips: d.nightDips,
          metadata: d
        }));

      case 'averageGlucose':
        return data.averageGlucose.daily.map(d => ({
          date: d.date,
          label: format(parseISO(d.date), 'MMM dd'),
          value: d.mean,
          stdDev: d.stdDev,
          metadata: d
        }));

      case 'nauc':
        return data.nauc.daily.map(d => ({
          date: d.date,
          label: format(parseISO(d.date), 'MMM dd'),
          value: d.nauc,
          avgNightGlucose: d.avgNightGlucose,
          metadata: d
        }));

      case 'mealSpikes':
        return data.mealSpikes.daily.map(d => ({
          date: d.date,
          label: format(parseISO(d.date), 'MMM dd'),
          value: d.count,
          avgSpike: d.avgSpike,
          metadata: d
        }));

      case 'cv':
        return data.averageGlucose.daily.map(d => ({
          date: d.date,
          label: format(parseISO(d.date), 'MMM dd'),
          value: d.cv,
          mean: d.mean,
          stdDev: d.stdDev,
          metadata: d
        }));

      default:
        return [];
    }
  };

  const getDetailsData = () => {
    if (!selectedDate) return [];

    switch (metricType) {
      case 'glucoseDips':
        return data.glucoseDips.details
          .filter(d => d.startTime.startsWith(selectedDate))
          .map((d) => ({
            label: format(parseISO(d.startTime), 'HH:mm'),
            value: d.duration,
            nadir: d.nadir,
            isDayTime: d.isDayTime,
            metadata: d
          }));

      case 'mealSpikes':
        return data.mealSpikes.details
          .filter(d => d.timestamp.startsWith(selectedDate))
          .map((d) => ({
            label: format(parseISO(d.timestamp), 'HH:mm'),
            value: d.spike,
            preGlucose: d.preGlucose,
            peakGlucose: d.peakGlucose,
            metadata: d
          }));

      default:
        return [];
    }
  };

  const chartData = getChartData();

  useEffect(() => {
    if (!svgRef.current || chartData.length === 0) return;

    // Clear previous chart
    d3.select(svgRef.current).selectAll('*').remove();

    const margin = { top: 20, right: 20, bottom: 60, left: 50 };
    const width = svgRef.current.clientWidth - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current)
      .attr('width', svgRef.current.clientWidth)
      .attr('height', height);

    const g = svg.append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Create scales
    const xScale = d3.scaleBand()
      .domain(chartData.map((_d, i) => i.toString()))
      .range([0, width])
      .padding(0.2);

    const yScale = d3.scaleLinear()
      .domain([0, d3.max(chartData, (d: any) => d.value) || 100])
      .nice()
      .range([chartHeight, 0]);

    // Add X axis
    g.append('g')
      .attr('transform', `translate(0,${chartHeight})`)
      .call(d3.axisBottom(xScale).tickFormat((d, i) => {
        const index = parseInt(d);
        // Show every nth label to avoid crowding
        const step = Math.ceil(chartData.length / 10);
        return i % step === 0 ? chartData[index].label : '';
      }))
      .selectAll('text')
      .attr('transform', 'rotate(-45)')
      .style('text-anchor', 'end')
      .style('font-size', '10px');

    // Add Y axis
    g.append('g')
      .call(d3.axisLeft(yScale))
      .style('font-size', '11px');

    // Add bars
    const bars = g.selectAll('.bar')
      .data(chartData as any[])
      .enter()
      .append('rect')
      .attr('class', 'bar')
      .attr('x', (_d: any, i: number) => xScale(i.toString()) || 0)
      .attr('y', (d: any) => yScale(d.value))
      .attr('width', xScale.bandwidth())
      .attr('height', (d: any) => chartHeight - yScale(d.value))
      .attr('fill', getBarColor)
      .attr('opacity', 0.8)
      .style('cursor', viewLevel === 'daily' && hasDetails() ? 'pointer' : 'default');

    // Add click handler for drill-down
    if (viewLevel === 'daily' && hasDetails()) {
      bars.on('click', (_event, d: any) => {
        if (d.date) {
          setSelectedDate(d.date);
          setViewLevel('details');
        }
      });

      // Hover effect
      bars.on('mouseenter', function() {
        d3.select(this).attr('opacity', 1);
      })
      .on('mouseleave', function() {
        d3.select(this).attr('opacity', 0.8);
      });
    }

    // Add tooltip
    const tooltip = d3.select('body').append('div')
      .attr('class', 'glucose-metrics-tooltip')
      .style('position', 'absolute')
      .style('visibility', 'hidden')
      .style('background-color', 'rgba(0, 0, 0, 0.8)')
      .style('color', 'white')
      .style('padding', '8px 12px')
      .style('border-radius', '4px')
      .style('font-size', '12px')
      .style('pointer-events', 'none')
      .style('z-index', '1000');

    bars.on('mouseenter', (_event, d: any) => {
      tooltip.style('visibility', 'visible')
        .html(getTooltipContent(d));
    })
    .on('mousemove', (event: any) => {
      tooltip
        .style('top', (event.pageY - 10) + 'px')
        .style('left', (event.pageX + 10) + 'px');
    })
    .on('mouseleave', () => {
      tooltip.style('visibility', 'hidden');
    });

    // Cleanup tooltip on unmount
    return () => {
      tooltip.remove();
    };
  }, [chartData, viewLevel, metricType, height]);

  const getBarColor = (d: any) => {
    switch (metricType) {
      case 'timeInRange':
        // Color by TIR percentage
        if (d.value >= 70) return '#10B981'; // Green
        if (d.value >= 50) return '#F59E0B'; // Yellow
        return '#EF4444'; // Red

      case 'glucoseDips':
        // Color by day/night in details view
        if (viewLevel === 'details') {
          return d.isDayTime ? '#F59E0B' : '#6366F1';
        }
        return color;

      default:
        return color;
    }
  };

  const getTooltipContent = (d: any) => {
    switch (metricType) {
      case 'timeInRange':
        return `
          <strong>${d.label}</strong><br/>
          TIR: ${d.value.toFixed(1)}%<br/>
          TBR: ${d.tbr.toFixed(1)}%<br/>
          TAR: ${d.tar.toFixed(1)}%
        `;

      case 'glucoseDips':
        if (viewLevel === 'daily') {
          return `
            <strong>${d.label}</strong><br/>
            Total: ${d.value} dips<br/>
            Day: ${d.dayDips} | Night: ${d.nightDips}
          `;
        } else {
          return `
            <strong>${d.label}</strong><br/>
            Duration: ${d.value} min<br/>
            Nadir: ${d.nadir.toFixed(0)} mg/dL<br/>
            ${d.isDayTime ? 'Day' : 'Night'} time
          `;
        }

      case 'averageGlucose':
        return `
          <strong>${d.label}</strong><br/>
          Mean: ${d.value.toFixed(1)} mg/dL<br/>
          Std Dev: ${d.stdDev.toFixed(1)} mg/dL
        `;

      case 'nauc':
        return `
          <strong>${d.label}</strong><br/>
          NAUC: ${d.value.toFixed(1)} mg·h/dL<br/>
          Avg Night Glucose: ${d.avgNightGlucose.toFixed(1)} mg/dL
        `;

      case 'mealSpikes':
        if (viewLevel === 'daily') {
          return `
            <strong>${d.label}</strong><br/>
            Spikes: ${d.value}<br/>
            Avg: ${d.avgSpike.toFixed(1)} mg/dL
          `;
        } else {
          return `
            <strong>${d.label}</strong><br/>
            Spike: ${d.value.toFixed(1)} mg/dL<br/>
            ${d.preGlucose.toFixed(0)} → ${d.peakGlucose.toFixed(0)} mg/dL
          `;
        }

      case 'cv':
        return `
          <strong>${d.label}</strong><br/>
          CV: ${d.value.toFixed(1)}%<br/>
          Mean: ${d.mean.toFixed(1)} mg/dL<br/>
          Std Dev: ${d.stdDev.toFixed(1)} mg/dL
        `;

      default:
        return '';
    }
  };

  const hasDetails = () => {
    return metricType === 'glucoseDips' || metricType === 'mealSpikes';
  };

  const handleBack = () => {
    if (viewLevel === 'details') {
      setViewLevel('daily');
      setSelectedDate(null);
    }
  };

  const getTitle = () => {
    if (viewLevel === 'daily') {
      return 'Daily Breakdown (Last 30 days)';
    } else {
      return `Details for ${selectedDate ? format(parseISO(selectedDate), 'MMM dd, yyyy') : ''}`;
    }
  };

  if (chartData.length === 0) {
    return (
      <div style={{ padding: '20px', textAlign: 'center', color: '#666' }}>
        No data available for chart
      </div>
    );
  }

  return (
    <div className="glucose-metrics-chart">
      <div className="chart-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div style={{ fontSize: '13px', fontWeight: '500' }}>{getTitle()}</div>
        {viewLevel === 'details' && (
          <button
            onClick={handleBack}
            style={{
              padding: '4px 12px',
              fontSize: '12px',
              background: '#3B82F6',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            ← Back to Daily
          </button>
        )}
      </div>
      <svg ref={svgRef} style={{ width: '100%' }}></svg>
      {viewLevel === 'daily' && hasDetails() && (
        <div style={{ fontSize: '11px', color: '#666', marginTop: '8px', textAlign: 'center' }}>
          Click on a bar to see details
        </div>
      )}
    </div>
  );
}

export default GlucoseMetricsChart;
