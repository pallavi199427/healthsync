import { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import { format } from 'date-fns';

export interface ClinicalSeries {
  key: string;
  label: string;
  color: string;
  fill?: boolean;
}

interface ClinicalChartProps {
  title: string;
  unit: string;
  data: Array<{ timestamp: string; [key: string]: any }>;
  series: ClinicalSeries[];
  height?: number;
  yMin?: number;
  yMax?: number;
  refLines?: Array<{ value: number; color: string; label?: string }>;
  emptyText?: string;
  latestValue?: string;
  latestLabel?: string;
}

export function ClinicalChart({
  title,
  unit,
  data,
  series,
  height = 180,
  yMin,
  yMax,
  refLines,
  emptyText = 'No data',
  latestValue,
  latestLabel,
}: ClinicalChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ visible: boolean; x: number; y: number; lines: string[] }>({
    visible: false, x: 0, y: 0, lines: [],
  });

  const parsed = useMemo(() =>
    data.map(d => ({ ...d, _ts: new Date(d.timestamp) })) as Array<{ [key: string]: any; _ts: Date; timestamp: string }>,
    [data]
  );

  const hash = useMemo(() =>
    `${data.length}:${height}:${yMin}:${yMax}:${series.map(s => s.key).join(',')}`,
    [data.length, height, yMin, yMax, series]
  );

  useEffect(() => {
    if (!svgRef.current || !wrapRef.current || parsed.length === 0) return;

    const W = wrapRef.current.clientWidth;
    const m = { top: 12, right: 16, bottom: 28, left: 44 };
    const w = W - m.left - m.right;
    const h = height - m.top - m.bottom;

    d3.select(svgRef.current).selectAll('*').remove();
    const svg = d3.select(svgRef.current).attr('width', W).attr('height', height);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    const xScale = d3.scaleTime()
      .domain(d3.extent(parsed, d => d._ts) as [Date, Date])
      .range([0, w]);

    const allVals: number[] = [];
    series.forEach(s => parsed.forEach(d => {
      const v = d[s.key];
      if (v != null && !isNaN(Number(v))) allVals.push(Number(v));
    }));
    if (refLines) refLines.forEach(r => allVals.push(r.value));

    const dataMin = allVals.length ? Math.min(...allVals) : 0;
    const dataMax = allVals.length ? Math.max(...allVals) : 100;
    const pad = (dataMax - dataMin) * 0.08 || 5;
    const domainMin = yMin !== undefined ? yMin : dataMin - pad;
    const domainMax = yMax !== undefined ? yMax : dataMax + pad;

    const yScale = d3.scaleLinear().domain([domainMin, domainMax]).range([h, 0]).nice();

    // Subtle horizontal grid only
    g.append('g')
      .call(d3.axisLeft(yScale).ticks(4).tickSize(-w).tickFormat(() => ''))
      .call(gg => {
        gg.select('.domain').remove();
        gg.selectAll('line')
          .attr('stroke', '#E2E8F0')
          .attr('stroke-dasharray', '3,3');
      });

    // Reference lines (e.g. normal ranges)
    if (refLines) {
      refLines.forEach(r => {
        const y0 = yScale(r.value);
        g.append('line')
          .attr('x1', 0).attr('x2', w)
          .attr('y1', y0).attr('y2', y0)
          .attr('stroke', r.color)
          .attr('stroke-width', 1)
          .attr('stroke-dasharray', '6,3')
          .attr('opacity', 0.7);
        if (r.label) {
          g.append('text')
            .attr('x', w - 2)
            .attr('y', y0 - 3)
            .attr('text-anchor', 'end')
            .attr('font-size', '9px')
            .attr('fill', r.color)
            .attr('opacity', 0.9)
            .text(r.label);
        }
      });
    }

    // X axis
    g.append('g')
      .attr('transform', `translate(0,${h})`)
      .call(d3.axisBottom(xScale).ticks(5).tickFormat(d => format(d as Date, 'HH:mm')))
      .call(gg => {
        gg.select('.domain').attr('stroke', '#E2E8F0');
        gg.selectAll('line').attr('stroke', '#E2E8F0');
        gg.selectAll('text').attr('fill', '#94A3B8').attr('font-size', '10px');
      });

    // Y axis
    g.append('g')
      .call(d3.axisLeft(yScale).ticks(4))
      .call(gg => {
        gg.select('.domain').remove();
        gg.selectAll('line').remove();
        gg.selectAll('text').attr('fill', '#94A3B8').attr('font-size', '10px');
      });

    // Series
    series.forEach(s => {
      const pts = parsed.filter(d => d[s.key] != null && !isNaN(Number(d[s.key])));

      if (s.fill) {
        const area = d3.area<any>()
          .x(d => xScale(d._ts))
          .y0(h)
          .y1(d => yScale(d[s.key]))
          .curve(d3.curveMonotoneX);
        g.append('path')
          .datum(pts)
          .attr('fill', s.color)
          .attr('opacity', 0.10)
          .attr('d', area);
      }

      const line = d3.line<any>()
        .x(d => xScale(d._ts))
        .y(d => yScale(d[s.key]))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(pts)
        .attr('fill', 'none')
        .attr('stroke', s.color)
        .attr('stroke-width', 1.5)
        .attr('d', line);
    });

    // Invisible hover overlay for tooltip
    const bisect = d3.bisector((d: any) => d._ts).left;
    const overlay = g.append('rect')
      .attr('width', w).attr('height', h)
      .attr('fill', 'none')
      .attr('pointer-events', 'all')
      .style('cursor', 'crosshair');

    const vLine = g.append('line')
      .attr('y1', 0).attr('y2', h)
      .attr('stroke', '#64748B')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '4,3')
      .attr('opacity', 0);

    overlay
      .on('mousemove', function(event) {
        const [mx] = d3.pointer(event);
        const date = xScale.invert(mx);
        const idx = bisect(parsed, date, 1);
        const d0 = parsed[idx - 1];
        const d1 = parsed[idx];
        const d = d1 && Math.abs(date.getTime() - d1._ts.getTime()) < Math.abs(date.getTime() - d0?._ts.getTime())
          ? d1 : d0;
        if (!d) return;

        vLine.attr('x1', xScale(d._ts)).attr('x2', xScale(d._ts)).attr('opacity', 1);

        const rect = wrapRef.current!.getBoundingClientRect();
        const lines = [format(d._ts, 'HH:mm')];
        series.forEach(s => {
          const v = d[s.key];
          if (v != null) lines.push(`${s.label}: ${Number(v).toFixed(1)} ${unit}`);
        });
        setTip({ visible: true, x: rect.left + mx + m.left, y: rect.top + m.top, lines });
      })
      .on('mouseleave', () => {
        vLine.attr('opacity', 0);
        setTip(t => ({ ...t, visible: false }));
      });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, parsed]);

  return (
    <div className="cc-card">
      <div className="cc-header">
        <div className="cc-title-row">
          <span className="cc-title">{title}</span>
          <span className="cc-unit">{unit}</span>
        </div>
        {latestValue && (
          <div className="cc-latest">
            <span className="cc-latest-val">{latestValue}</span>
            {latestLabel && <span className="cc-latest-lbl">{latestLabel}</span>}
          </div>
        )}
      </div>

      <div ref={wrapRef} className="cc-body">
        {parsed.length === 0 ? (
          <div className="cc-empty" style={{ height }}>{emptyText}</div>
        ) : (
          <svg ref={svgRef} />
        )}
      </div>

      {tip.visible && (
        <div
          className="cc-tip"
          style={{ left: tip.x + 12, top: tip.y + 8 }}
        >
          {tip.lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}

      <style>{`
        .cc-card {
          background: #fff;
          border: 1px solid #E2E8F0;
          border-radius: 8px;
          overflow: visible;
          position: relative;
        }
        .cc-header {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          padding: 10px 14px 6px;
          border-bottom: 1px solid #F1F5F9;
        }
        .cc-title-row {
          display: flex;
          align-items: baseline;
          gap: 5px;
        }
        .cc-title {
          font-size: 12px;
          font-weight: 600;
          color: #374151;
          letter-spacing: 0.1px;
        }
        .cc-unit {
          font-size: 10px;
          color: #94A3B8;
          font-weight: 500;
        }
        .cc-latest {
          display: flex;
          align-items: baseline;
          gap: 4px;
        }
        .cc-latest-val {
          font-size: 15px;
          font-weight: 700;
          color: #0F172A;
        }
        .cc-latest-lbl {
          font-size: 10px;
          color: #94A3B8;
        }
        .cc-body {
          padding: 4px 4px 2px;
        }
        .cc-body svg {
          display: block;
        }
        .cc-empty {
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 12px;
          color: #CBD5E1;
        }
        .cc-tip {
          position: fixed;
          background: #1E293B;
          color: #F1F5F9;
          border-radius: 6px;
          padding: 7px 10px;
          font-size: 11px;
          line-height: 1.7;
          pointer-events: none;
          z-index: 9999;
          white-space: nowrap;
          box-shadow: 0 4px 12px rgba(0,0,0,0.25);
        }
        .cc-tip div:first-child {
          color: #94A3B8;
          font-size: 10px;
          margin-bottom: 1px;
        }
      `}</style>
    </div>
  );
}
