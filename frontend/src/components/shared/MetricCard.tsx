import React from 'react';
import type { MetricValue } from '../../types/healthMetrics';

interface MetricCardProps {
  label: string;
  value: MetricValue;
  icon?: React.ReactNode;
}

/**
 * Small card component for displaying a single metric value.
 * Shows value, unit, optional trend, and status indicator.
 */
export function MetricCard({ label, value, icon }: MetricCardProps) {
  const getStatusColor = (status?: string) => {
    switch (status) {
      case 'normal':
        return '#10b981';
      case 'warning':
        return '#f59e0b';
      case 'critical':
        return '#ef4444';
      default:
        return '#6b7280';
    }
  };

  const getTrendIcon = (trend?: string) => {
    switch (trend) {
      case 'up':
        return (
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M8 12V4M8 4L4 8M8 4L12 8" />
          </svg>
        );
      case 'down':
        return (
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M8 4V12M8 12L4 8M8 12L12 8" />
          </svg>
        );
      case 'stable':
        return (
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M4 8H12" />
          </svg>
        );
      default:
        return null;
    }
  };

  return (
    <div className="metric-card">
      <div className="metric-header">
        {icon && <div className="metric-icon">{icon}</div>}
        <span className="metric-label">{label}</span>
      </div>

      <div className="metric-value-container">
        <div className="metric-main">
          <span className="metric-value">{value.value}</span>
          <span className="metric-unit">{value.unit}</span>
        </div>

        <div className="metric-indicators">
          {value.trend && (
            <span className="metric-trend">{getTrendIcon(value.trend)}</span>
          )}
          {value.status && (
            <span
              className="metric-status"
              style={{ backgroundColor: getStatusColor(value.status) }}
            ></span>
          )}
        </div>
      </div>

      <style>{`
        .metric-card {
          background: white;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
          transition: transform 0.2s, box-shadow 0.2s;
        }

        .metric-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
        }

        .metric-header {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .metric-icon {
          display: flex;
          align-items: center;
          color: #6b7280;
        }

        .metric-icon svg {
          width: 16px;
          height: 16px;
        }

        .metric-label {
          font-size: 13px;
          font-weight: 500;
          color: #6b7280;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        .metric-value-container {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
        }

        .metric-main {
          display: flex;
          align-items: baseline;
          gap: 6px;
        }

        .metric-value {
          font-size: 28px;
          font-weight: 700;
          color: #1f2937;
          line-height: 1;
        }

        .metric-unit {
          font-size: 14px;
          font-weight: 500;
          color: #9ca3af;
        }

        .metric-indicators {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .metric-trend {
          display: flex;
          color: #6b7280;
        }

        .metric-status {
          width: 12px;
          height: 12px;
          border-radius: 50%;
          border: 2px solid white;
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1);
        }
      `}</style>
    </div>
  );
}
