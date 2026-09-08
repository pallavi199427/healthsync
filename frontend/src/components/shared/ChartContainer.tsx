import React from 'react';

interface ChartContainerProps {
  title: string;
  subtitle?: string;
  isLoading?: boolean;
  error?: string | null;
  children: React.ReactNode;
  actions?: React.ReactNode;
}

/**
 * Reusable container component for metric charts.
 * Provides consistent styling, loading states, and error handling.
 */
export function ChartContainer({
  title,
  subtitle,
  isLoading = false,
  error = null,
  children,
  actions,
}: ChartContainerProps) {
  return (
    <div className="chart-container">
      <div className="chart-header">
        <div className="chart-title-section">
          <h3 className="chart-title">{title}</h3>
          {subtitle && <p className="chart-subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="chart-actions">{actions}</div>}
      </div>

      <div className="chart-content">
        {isLoading && (
          <div className="chart-loading">
            <div className="spinner"></div>
            <p>Loading data...</p>
          </div>
        )}

        {error && !isLoading && (
          <div className="chart-error">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <p>{error}</p>
          </div>
        )}

        {!isLoading && !error && children}
      </div>

      <style>{`
        .chart-container {
          background: white;
          border: 1px solid #e5e7eb;
          border-radius: 10px;
          padding: 16px;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
          transition: box-shadow 0.2s ease;
        }

        .chart-container:hover {
          box-shadow: 0 3px 6px rgba(0, 0, 0, 0.08);
        }

        .chart-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 12px;
          padding-bottom: 10px;
          border-bottom: 1px solid #f1f5f9;
        }

        .chart-title-section {
          flex: 1;
        }

        .chart-title {
          font-size: 13px;
          font-weight: 600;
          color: #1f2937;
          margin: 0 0 2px 0;
        }

        .chart-subtitle {
          font-size: 11px;
          color: #6b7280;
          margin: 0;
        }

        .chart-actions {
          display: flex;
          gap: 8px;
          align-items: center;
        }

        .chart-content {
          min-height: 220px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .chart-loading {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          color: #6b7280;
        }

        .spinner {
          width: 40px;
          height: 40px;
          border: 3px solid #e5e7eb;
          border-top-color: #3b82f6;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        .chart-error {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          color: #ef4444;
          text-align: center;
          padding: 20px;
        }

        .chart-error svg {
          color: #ef4444;
        }

        .chart-error p {
          margin: 0;
          font-size: 14px;
        }

        @media (max-width: 768px) {
          .chart-container {
            padding: 20px;
            border-radius: 10px;
          }

          .chart-content {
            min-height: 250px;
          }

          .chart-title {
            font-size: 16px;
          }

          .chart-subtitle {
            font-size: 13px;
          }
        }
      `}</style>
    </div>
  );
}
