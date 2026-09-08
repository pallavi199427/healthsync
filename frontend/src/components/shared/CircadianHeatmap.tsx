import { useEffect, useState } from 'react';
import { fetchAGPData, AGPData } from '../../services/healthMetricsApi';
import './CircadianHeatmap.css';

interface CircadianHeatmapProps {
  userId: string;
  selectedDate: string;
}

export function CircadianHeatmap({ userId, selectedDate }: CircadianHeatmapProps) {
  const [agp, setAgp] = useState<AGPData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const end = new Date(selectedDate);
        const endDateStr = end.toISOString().split('T')[0];
        const startDateStr = new Date(end.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        
        const data = await fetchAGPData({ userId, startDate: startDateStr, endDate: endDateStr, intervalMinutes: 60 });
        setAgp(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [userId, selectedDate]);

  if (loading) {
    return (
      <div className="ch-container ch-loading">
        <div className="ch-spinner"></div>
      </div>
    );
  }

  if (!agp || !agp.percentiles.median || agp.percentiles.median.length === 0) {
    return (
      <div className="ch-container">
        <div className="ch-header">
          <h3>Circadian Baseline</h3>
        </div>
        <div style={{ color: 'var(--r365-fg-4)', fontSize: '13px', padding: '20px 0', textAlign: 'center' }}>
          Not enough historical AGP data for a 14-day heatmap.
        </div>
      </div>
    );
  }

  const hours = Array.from({ length: 24 }, (_, i) => i);

  // Helper to determine color intensity based on glucose
  function getColorClass(value: number) {
    if (value < 70) return 'ch-low';
    if (value <= 110) return 'ch-target-opt';
    if (value <= 140) return 'ch-target';
    if (value <= 180) return 'ch-high';
    return 'ch-vhigh';
  }

  return (
    <div className="ch-container">
      <div className="ch-header">
        <h3>Circadian Baseline <span>(14-Day Median Glucose)</span></h3>
        <div className="ch-legend">
          <span className="ch-leg-item"><div className="ch-dot ch-low"></div> Low &lt;70</span>
          <span className="ch-leg-item"><div className="ch-dot ch-target-opt"></div> Optimal 70-110</span>
          <span className="ch-leg-item"><div className="ch-dot ch-target"></div> Target 111-140</span>
          <span className="ch-leg-item"><div className="ch-dot ch-high"></div> High 141-180</span>
          <span className="ch-leg-item"><div className="ch-dot ch-vhigh"></div> &gt;180</span>
        </div>
      </div>
      <div className="ch-track">
        {hours.map((hr, idx) => {
          const val = agp.percentiles.median[idx];
          if (val === undefined) return null;
          const displayHr = hr === 0 ? '12a' : hr < 12 ? `${hr}a` : hr === 12 ? '12p' : `${hr - 12}p`;
          return (
            <div key={hr} className="ch-block-container">
              <div 
                className={`ch-block ${getColorClass(val)}`}
                title={`${displayHr}: ${Math.round(val)} mg/dL`}
              >
                <div className="ch-tooltip">
                  <strong>{displayHr}</strong><br/>{Math.round(val)} mg/dL
                </div>
              </div>
              <div className="ch-label">{hr % 4 === 0 ? displayHr : ''}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
