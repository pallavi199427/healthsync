import React, { useEffect, useState } from 'react';
import { API_CONFIG, apiUrl } from '../../config/apiConfig';
import { apiFetch } from '../../services/apiClient';
import { logger } from '../../utils/logger';
import './CGMWindow.css';

interface CGMDevice {
  deviceType: string;
  deviceId: string | null;
  sessionStartedAt: string | null;
  expiresAt: string | null;
  status: string;
  tableSource: string;
}

interface CGMWindowProps {
  userId: string;
  defaultExpanded?: boolean;
}

const CGM_SESSION_DAYS = 15;

export const CGMWindow: React.FC<CGMWindowProps> = ({ userId, defaultExpanded = true }) => {
  const [cgmDevices, setCgmDevices] = useState<CGMDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(defaultExpanded);

  const fetchCGMDevices = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ devices?: CGMDevice[] }>(
        apiUrl(API_CONFIG.BACKEND_API_URL, `/devices/history?include_inactive=true&user_id=${userId}`)
      );
      const cgms = (data.devices || []).filter((d: CGMDevice) => d.tableSource === 'cgm');
      setCgmDevices(cgms);
    } catch (err) {
      logger.error('Error fetching CGM devices:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userId) fetchCGMDevices();
  }, [userId]);

  const calculateExpiry = (sessionStartedAt: string | null): {
    text: string;
    severity: 'expired' | 'critical' | 'warning' | 'ok';
  } => {
    if (!sessionStartedAt) {
      return { text: 'No session', severity: 'expired' };
    }
    try {
      const startDate = new Date(sessionStartedAt);
      const expiryDate = new Date(startDate);
      expiryDate.setDate(expiryDate.getDate() + CGM_SESSION_DAYS);
      const now = new Date();
      const diffMs = expiryDate.getTime() - now.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      if (diffDays < 0) return { text: 'Expired', severity: 'expired' };
      if (diffDays === 0) return { text: 'Expires today', severity: 'critical' };
      if (diffDays === 1) return { text: '1 day left', severity: 'critical' };
      if (diffDays <= 3) return { text: `${diffDays} days left`, severity: 'warning' };
      return { text: `${diffDays} days left`, severity: 'ok' };
    } catch {
      return { text: 'Unknown', severity: 'expired' };
    }
  };

  const formatDate = (dateString: string | null): string => {
    if (!dateString) return '—';
    try {
      return new Date(dateString).toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Kolkata',
      });
    } catch {
      return dateString;
    }
  };

  return (
    <div className="cgm-window">
      {/* Header */}
      <button
        className="cgm-window-header"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="cgm-window-title-wrap">
          <svg className="cgm-window-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          <span className="cgm-window-title">CGM WEAR WINDOW</span>
        </div>
        <svg
          className={`cgm-window-chevron ${expanded ? 'expanded' : ''}`}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <polyline points="4 6 8 10 12 6" />
        </svg>
      </button>

      {/* Content */}
      {expanded && (
        <div className="cgm-window-content">
          {loading ? (
            <div className="cgm-window-loading">
              <div className="cgm-spinner" />
              <p>Loading sensors…</p>
            </div>
          ) : cgmDevices.length === 0 ? (
            <div className="cgm-window-empty">
              <p>No CGM sensors paired</p>
            </div>
          ) : (
            <div className="cgm-window-list">
              {cgmDevices.map((device, index) => {
                const expiry = calculateExpiry(device.sessionStartedAt);
                return (
                  <div key={index} className={`cgm-window-item cgm-status-${expiry.severity}`}>
                    <div className="cgm-item-left">
                      <span className="cgm-item-label">Sensor {index + 1}</span>
                      <span className="cgm-item-status">{expiry.text}</span>
                    </div>
                    <div className="cgm-item-right">
                      <span className="cgm-item-date">
                        Applied: {formatDate(device.sessionStartedAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
