import { useState } from 'react';
import './TimeInRangeBar.css';

interface TimeInRangeBarProps {
  tbr: number;
  tir: number;
  tar: number;
  showPercentages?: boolean;
}

function TimeInRangeBar({ tbr, tir, tar, showPercentages = true }: TimeInRangeBarProps) {
  const [hoveredSegment, setHoveredSegment] = useState<string | null>(null);

  return (
    <div className="tir-bar-container">
      <div className="tir-bar">
        <div
          className={`tir-segment tbr ${hoveredSegment === 'tbr' ? 'hovered' : ''}`}
          style={{ width: `${tbr}%` }}
          onMouseEnter={() => setHoveredSegment('tbr')}
          onMouseLeave={() => setHoveredSegment(null)}
        >
          {showPercentages && tbr > 5 && <span className="tir-label">{tbr}%</span>}
          {hoveredSegment === 'tbr' && (
            <div className="tir-tooltip">
              <div className="tir-tooltip-title">Time Below Range</div>
              <div className="tir-tooltip-value">{tbr}%</div>
              <div className="tir-tooltip-desc">&lt; 70 mg/dL</div>
            </div>
          )}
        </div>
        <div
          className={`tir-segment tir ${hoveredSegment === 'tir' ? 'hovered' : ''}`}
          style={{ width: `${tir}%` }}
          onMouseEnter={() => setHoveredSegment('tir')}
          onMouseLeave={() => setHoveredSegment(null)}
        >
          {showPercentages && tir > 10 && <span className="tir-label">{tir}%</span>}
          {hoveredSegment === 'tir' && (
            <div className="tir-tooltip">
              <div className="tir-tooltip-title">Time In Range</div>
              <div className="tir-tooltip-value">{tir}%</div>
              <div className="tir-tooltip-desc">70-180 mg/dL</div>
            </div>
          )}
        </div>
        <div
          className={`tir-segment tar ${hoveredSegment === 'tar' ? 'hovered' : ''}`}
          style={{ width: `${tar}%` }}
          onMouseEnter={() => setHoveredSegment('tar')}
          onMouseLeave={() => setHoveredSegment(null)}
        >
          {showPercentages && tar > 5 && <span className="tir-label">{tar}%</span>}
          {hoveredSegment === 'tar' && (
            <div className="tir-tooltip">
              <div className="tir-tooltip-title">Time Above Range</div>
              <div className="tir-tooltip-value">{tar}%</div>
              <div className="tir-tooltip-desc">&gt; 180 mg/dL</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default TimeInRangeBar;
