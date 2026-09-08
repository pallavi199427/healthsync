import React, { useEffect, useState } from 'react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import { logger } from '../utils/logger';
import './DailyMetricsSummary.css';

interface MetricValue {
  value: number | null;
  unit: string | null;
  label: string;
}

interface DailyMetrics {
  ehba1c_value?: MetricValue;
  gss_day?: MetricValue;
  gss_night?: MetricValue;
}

interface DailyMetricsResponse {
  date: string;
  date_yyyymmdd: number;
  metrics: DailyMetrics;
}

interface DailyMetricsSummaryProps {
  userId: string;
  selectedDate: string; // Format: YYYY-MM-DD
}

const DailyMetricsSummary: React.FC<DailyMetricsSummaryProps> = ({ userId, selectedDate }) => {
  const [metrics, setMetrics] = useState<DailyMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchMetrics = async () => {
      setLoading(true);
      setError(null);

      try {
        // Convert YYYY-MM-DD to YYYYMMDD format
        const dateYYYYMMDD = selectedDate.replace(/-/g, '');

        const data = await apiFetch<DailyMetricsResponse[]>(
          apiUrl(API_CONFIG.BACKEND_API_URL, `/health/metrics/daily?user_id=${userId}&days=${dateYYYYMMDD}&latest_only=true`)
        );

        if (data && data.length > 0 && data[0].metrics) {
          setMetrics(data[0].metrics);
        } else {
          setMetrics(null);
        }
      } catch (err) {
        logger.error('Error fetching daily metrics:', err);
        setError(err instanceof Error ? err.message : 'Failed to fetch metrics');
        setMetrics(null);
      } finally {
        setLoading(false);
      }
    };

    if (userId && selectedDate) {
      fetchMetrics();
    }
  }, [userId, selectedDate]);

  if (loading) {
    return (
      <div className="daily-metrics-summary loading">
        <div className="metrics-grid">
          <div className="metric-card skeleton">
            <div className="metric-label skeleton-text"></div>
            <div className="metric-value skeleton-text"></div>
          </div>
          <div className="metric-card skeleton">
            <div className="metric-label skeleton-text"></div>
            <div className="metric-value skeleton-text"></div>
          </div>
          <div className="metric-card skeleton">
            <div className="metric-label skeleton-text"></div>
            <div className="metric-value skeleton-text"></div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="daily-metrics-summary error">
        <div className="error-message">
          <span className="error-icon">⚠️</span>
          <span>Failed to load daily metrics</span>
        </div>
      </div>
    );
  }

  const formatMetricValue = (metric: MetricValue | undefined): string => {
    if (!metric || metric.value === null || metric.value === undefined) {
      return 'N/A';
    }

    const formattedValue = typeof metric.value === 'number'
      ? metric.value.toFixed(2)
      : metric.value;

    return metric.unit ? `${formattedValue} ${metric.unit}` : String(formattedValue);
  };

  return (
    <div className="daily-metrics-summary">
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-label">eHbA1c</div>
          <div className="metric-value">
            {formatMetricValue(metrics?.ehba1c_value)}
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label">GSS Day</div>
          <div className="metric-value">
            {formatMetricValue(metrics?.gss_day)}
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label">GSS Night</div>
          <div className="metric-value">
            {formatMetricValue(metrics?.gss_night)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default DailyMetricsSummary;
