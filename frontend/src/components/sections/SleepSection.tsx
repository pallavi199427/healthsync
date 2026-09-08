import { useEffect, useRef, useMemo } from 'react';
import * as d3 from 'd3';
import { format } from 'date-fns';
import { useHealthMetrics } from '../../hooks/useHealthMetrics';
import { formatDuration } from '../../services/formatService';
import type { SleepReading } from '../../types/healthMetrics';

interface SleepSectionProps {
  userId: string;
  selectedDate: string;
}

const STAGE_COLOR: Record<string, string> = {
  deep:  '#1E40AF',
  light: '#60A5FA',
  rem:   '#8B5CF6',
  awake: '#F59E0B',
};
const STAGE_LEVEL: Record<string, number> = { awake: 4, rem: 3, light: 2, deep: 1 };

function SleepTimeline({ data }: { data: SleepReading[] }) {
  const svgRef  = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const parsed = useMemo(() => data.map(d => ({
    ...d,
    start: new Date(d.timestamp),
    end:   d.end_timestamp ? new Date(d.end_timestamp) : new Date(d.timestamp),
    level: STAGE_LEVEL[d.stage.toLowerCase()] ?? 2,
    color: STAGE_COLOR[d.stage.toLowerCase()] ?? '#94A3B8',
  })), [data]);

  useEffect(() => {
    if (!svgRef.current || !wrapRef.current || parsed.length === 0) return;

    const W = wrapRef.current.clientWidth;
    const H = 130;
    const m = { top: 16, right: 12, bottom: 24, left: 44 };
    const w = W - m.left - m.right;
    const h = H - m.top - m.bottom;

    d3.select(svgRef.current).selectAll('*').remove();
    const svg = d3.select(svgRef.current).attr('width', W).attr('height', H);
    const g   = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    const xExt = [
      d3.min(parsed, d => d.start)!,
      d3.max(parsed, d => d.end)!,
    ] as [Date, Date];

    const xScale = d3.scaleTime().domain(xExt).range([0, w]);
    const yScale = d3.scaleLinear().domain([0.5, 4.5]).range([h, 0]);

    // Subtle y gridlines
    g.append('g')
      .call(d3.axisLeft(yScale).tickValues([1,2,3,4]).tickSize(-w).tickFormat(() => ''))
      .call(gg => {
        gg.select('.domain').remove();
        gg.selectAll('line').attr('stroke', '#E2E8F0').attr('stroke-dasharray', '3,3');
      });

    // Y axis labels
    g.append('g')
      .call(d3.axisLeft(yScale).tickValues([1,2,3,4]).tickFormat(d => {
        return ({ 1:'Deep', 2:'Light', 3:'REM', 4:'Awake' } as any)[d as number] ?? '';
      }))
      .call(gg => {
        gg.select('.domain').remove();
        gg.selectAll('line').remove();
        gg.selectAll('text').attr('fill', '#94A3B8').attr('font-size', '9px');
      });

    // X axis
    g.append('g')
      .attr('transform', `translate(0,${h})`)
      .call(d3.axisBottom(xScale).ticks(5).tickFormat(d => format(d as Date, 'HH:mm')))
      .call(gg => {
        gg.select('.domain').attr('stroke', '#E2E8F0');
        gg.selectAll('line').attr('stroke', '#E2E8F0');
        gg.selectAll('text').attr('fill', '#94A3B8').attr('font-size', '9px');
      });

    // Sleep stage bars
    parsed.forEach(d => {
      const x  = xScale(d.start);
      const x2 = xScale(d.end);
      const bw = Math.max(x2 - x, 2);
      const yc = yScale(d.level);
      const bh = Math.abs(yScale(d.level - 0.38) - yScale(d.level + 0.38));

      g.append('rect')
        .attr('x', x).attr('y', yc - bh / 2)
        .attr('width', bw).attr('height', bh)
        .attr('fill', d.color)
        .attr('rx', 2)
        .attr('opacity', 0.85);
    });

    // Sleep start / wake markers
    const sleepStart = d3.min(parsed, d => d.start)!;
    const sleepEnd   = d3.max(parsed, d => d.end)!;

    [{ t: sleepStart, color: '#10B981', label: format(sleepStart, 'h:mm a') },
     { t: sleepEnd,   color: '#F59E0B', label: format(sleepEnd,   'h:mm a') }]
      .forEach(({ t, color, label }) => {
        const x = xScale(t);
        g.append('line')
          .attr('x1', x).attr('x2', x).attr('y1', 0).attr('y2', h)
          .attr('stroke', color).attr('stroke-width', 1.5)
          .attr('stroke-dasharray', '5,4').attr('opacity', 0.7);
        g.append('text')
          .attr('x', x).attr('y', -3)
          .attr('text-anchor', 'middle')
          .attr('font-size', '9px').attr('font-weight', '600')
          .attr('fill', color).text(label);
      });

  }, [parsed]);

  if (data.length === 0) return null;

  return (
    <div ref={wrapRef}>
      <svg ref={svgRef} style={{ display: 'block' }} />
    </div>
  );
}

export function SleepSection({ userId, selectedDate }: SleepSectionProps) {
  const sleep = useHealthMetrics<SleepReading>({ userId, metricType: 'sleep', date: selectedDate });
  const summary = sleep.summary;
  const bd = summary?.sleep_breakdown;

  const stats = [
    { dot: '#0EA5E9', label: 'Total',  val: summary ? formatDuration(summary.total_sleep_hours || 0) : null },
    { dot: '#1E40AF', label: 'Deep',   val: bd ? formatDuration(bd.deep_hours  || 0) : null },
    { dot: '#60A5FA', label: 'Light',  val: bd ? formatDuration(bd.light_hours || 0) : null },
    { dot: '#8B5CF6', label: 'REM',    val: bd ? formatDuration(bd.rem_hours   || 0) : null },
    { dot: '#F59E0B', label: 'Awake',  val: bd && (bd.awake_hours ?? 0) > 0 ? formatDuration(bd.awake_hours!) : null },
  ].filter(s => s.val !== null);

  return (
    <div className="cs-section">
      <div className="cs-section-label">Sleep</div>
      <div className="cc-card">
        <div className="cc-header">
          <div className="cc-title-row">
            <span className="cc-title">Sleep Stages</span>
          </div>
          {stats.length > 0 && (
            <div className="ss-stat-row">
              {stats.map((s, i) => (
                <div key={i} className="ss-stat-item">
                  <span className="ss-dot" style={{ background: s.dot }} />
                  <span className="ss-lbl">{s.label}</span>
                  <span className="ss-val">{s.val}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="cc-body">
          {sleep.isLoading ? (
            <div className="cc-empty" style={{ height: 130 }}>Loading…</div>
          ) : sleep.data.length === 0 ? (
            <div className="cc-empty" style={{ height: 130 }}>No sleep data</div>
          ) : (
            <SleepTimeline data={sleep.data} />
          )}
        </div>

        {/* Legend */}
        <div className="ss-legend">
          {Object.entries(STAGE_COLOR).map(([stage, color]) => (
            <div key={stage} className="ss-legend-item">
              <span className="ss-legend-dot" style={{ background: color }} />
              <span>{stage.charAt(0).toUpperCase() + stage.slice(1)}</span>
            </div>
          ))}
        </div>
      </div>

      <style>{`
        .ss-stat-row {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }
        .ss-stat-item {
          display: flex;
          align-items: center;
          gap: 4px;
        }
        .ss-dot {
          width: 8px;
          height: 8px;
          border-radius: 2px;
          flex-shrink: 0;
        }
        .ss-lbl {
          font-size: 10px;
          font-weight: 600;
          color: #64748B;
          text-transform: uppercase;
          letter-spacing: 0.3px;
        }
        .ss-val {
          font-size: 12px;
          font-weight: 700;
          color: #0F172A;
        }
        .ss-legend {
          display: flex;
          gap: 14px;
          padding: 6px 14px 10px;
          flex-wrap: wrap;
        }
        .ss-legend-item {
          display: flex;
          align-items: center;
          gap: 5px;
          font-size: 10px;
          color: #64748B;
        }
        .ss-legend-dot {
          width: 10px;
          height: 10px;
          border-radius: 2px;
        }
      `}</style>
    </div>
  );
}
