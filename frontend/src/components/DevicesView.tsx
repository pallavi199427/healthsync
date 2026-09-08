import React, { useEffect, useState } from 'react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import { logger } from '../utils/logger';
import './DevicesView.css';

interface Device {
  deviceType: string;
  deviceId: string | null;
  mappedAt: string;
  sessionStartedAt: string | null;
  expiresAt: string | null;
  status: string;
  tableSource: string;
  batteryLevel: number | null;
  batteryUpdatedAt: string | null;
}

interface DevicesViewProps {
  userId: string;
  onBack: () => void;
}

type FilterState = 'all' | 'active' | 'inactive';

const CGM_SESSION_DAYS = 15;

const DevicesView: React.FC<DevicesViewProps> = ({ userId, onBack }) => {
  const [allDevices, setAllDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterState>('all');

  const fetchDevices = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ devices?: Device[] }>(
        apiUrl(API_CONFIG.BACKEND_API_URL, `/devices/history?include_inactive=true&user_id=${userId}`)
      );
      setAllDevices(data.devices || []);
    } catch (err) {
      logger.error('Error fetching devices:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch devices');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userId) fetchDevices();
  }, [userId]);

  const formatDate = (dateString: string | null): string => {
    if (!dateString) return '—';
    try {
      return new Date(dateString).toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      });
    } catch {
      return dateString;
    }
  };

  const getDeviceTypeLabel = (deviceType: string): string => {
    switch (deviceType.toUpperCase()) {
      case 'CGM':
        return 'Continuous Glucose Monitor';
      case 'FITNESS_BAND':
        return 'Fitness Band';
      case 'BLE':
        return 'Bluetooth Device';
      default:
        return deviceType;
    }
  };

  const calculateExpiry = (
    sessionStartedAt: string | null,
    tableSource: string
  ): {
    text: string;
    severity: 'expired' | 'critical' | 'warning' | 'ok' | null;
    expiryDate: string | null;
    daysLeft: number | null;
  } => {
    if (tableSource !== 'cgm' || !sessionStartedAt) {
      return { text: '', severity: null, expiryDate: null, daysLeft: null };
    }

    try {
      const startDate = new Date(sessionStartedAt);
      const expiryDate = new Date(startDate);
      expiryDate.setDate(expiryDate.getDate() + CGM_SESSION_DAYS);
      const now = new Date();
      const diffMs = expiryDate.getTime() - now.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      if (diffDays < 0) {
        return { text: 'Expired', severity: 'expired', expiryDate: expiryDate.toISOString(), daysLeft: diffDays };
      }
      if (diffDays <= 1) {
        return { text: diffDays === 0 ? 'Expires today' : '1 day left', severity: 'critical', expiryDate: expiryDate.toISOString(), daysLeft: diffDays };
      }
      if (diffDays <= 3) {
        return { text: `${diffDays} days left`, severity: 'warning', expiryDate: expiryDate.toISOString(), daysLeft: diffDays };
      }
      return { text: `${diffDays} days left`, severity: 'ok', expiryDate: expiryDate.toISOString(), daysLeft: diffDays };
    } catch {
      return { text: '', severity: null, expiryDate: null, daysLeft: null };
    }
  };

  const isDeviceActive = (device: Device): boolean => {
    if (device.tableSource === 'cgm') {
      const expiry = calculateExpiry(device.sessionStartedAt, device.tableSource);
      return expiry.severity !== 'expired';
    }
    return device.status.toLowerCase() === 'active';
  };

  const cgmDevices = allDevices
    .filter((device) => device.tableSource === 'cgm')
    .sort((a, b) => {
      const aDate = a.sessionStartedAt ? new Date(a.sessionStartedAt).getTime() : 0;
      const bDate = b.sessionStartedAt ? new Date(b.sessionStartedAt).getTime() : 0;
      return bDate - aDate;
    });

  const sensorsUsedCount = cgmDevices.length;
  const latestCgm = cgmDevices[0] ?? null;
  const latestCgmExpiry = latestCgm ? calculateExpiry(latestCgm.sessionStartedAt, latestCgm.tableSource) : null;
  const currentActiveCgm = cgmDevices.find((device) => isDeviceActive(device)) ?? null;
  const currentActiveCgmExpiry = currentActiveCgm
    ? calculateExpiry(currentActiveCgm.sessionStartedAt, currentActiveCgm.tableSource)
    : null;

  const currentStatusHeadline = (() => {
    if (!currentActiveCgm) return 'No active CGM';
    if (!currentActiveCgmExpiry) return 'Active CGM';
    if (currentActiveCgmExpiry.severity === 'critical') return 'Active CGM, expires today';
    if (currentActiveCgmExpiry.severity === 'warning') return 'Active CGM, nearing end';
    return 'Active CGM in place';
  })();

  const currentStatusTone = currentActiveCgm
    ? (currentActiveCgmExpiry?.severity ?? 'ok')
    : 'inactive';

  const latestStatusLabel = (() => {
    if (!latestCgm || !latestCgmExpiry) return 'No sensor history';
    if (latestCgmExpiry.severity === 'expired') return 'Last sensor expired';
    if (latestCgmExpiry.severity === 'critical') return 'Last sensor needs immediate review';
    if (latestCgmExpiry.severity === 'warning') return 'Last sensor nearing end';
    return 'Last sensor active';
  })();

  const latestStatusTone = latestCgmExpiry?.severity ?? 'ok';

  const filteredDevices = allDevices
    .filter((device) => {
      if (filter === 'active') return isDeviceActive(device);
      if (filter === 'inactive') return !isDeviceActive(device);
      return true;
    })
    .sort((a, b) => {
      const aDate = a.mappedAt ? new Date(a.mappedAt).getTime() : 0;
      const bDate = b.mappedAt ? new Date(b.mappedAt).getTime() : 0;
      return bDate - aDate;
    });

  return (
    <div className="dv-root">
      <div className="dv-shell">
        <div className="dv-toolbar">
          <button className="dv-back" onClick={onBack}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10 3L5 8l5 5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back to patient
          </button>

          <div className="dv-toolbar-title">
            <span className="dv-eyebrow">Doctor View</span>
            <h1>CGM snapshot</h1>
          </div>

          <button className="dv-refresh" onClick={fetchDevices} disabled={loading} title="Refresh">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className={loading ? 'spin' : ''}>
              <path d="M4 4a8 8 0 0112.98 3M4 4v4h4M16 16a8 8 0 01-12.98-3M16 16v-4h-4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Refresh
          </button>
        </div>

        {loading && allDevices.length === 0 ? (
          <div className="dv-state-center">
            <div className="dv-spinner" />
            <p className="dv-state-text">Loading device records…</p>
          </div>
        ) : error ? (
          <div className="dv-state-center dv-state-error">
            <div className="dv-state-icon-wrap dv-state-icon-wrap--error">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <h3>Unable to load devices</h3>
            <p>{error}</p>
            <button className="dv-retry-btn" onClick={fetchDevices}>Retry</button>
          </div>
        ) : (
          <>
            <div className="dv-doctor-grid">
              <section className={`dv-current-card dv-current-card--${currentStatusTone}`}>
                <span className="dv-label">Current CGM</span>
                <strong className="dv-current-title">{currentStatusHeadline}</strong>
                <p className="dv-support">
                  {currentActiveCgm
                    ? `${currentActiveCgm.deviceId ? `Sensor ${currentActiveCgm.deviceId} • ` : ''}Started ${formatDate(currentActiveCgm.sessionStartedAt)}`
                    : 'The patient does not have a currently active CGM session.'}
                </p>
                <div className="dv-current-meta">
                  <div>
                    <span className="dv-label">Expected end</span>
                    <p>{formatDate(currentActiveCgmExpiry?.expiryDate || currentActiveCgm?.expiresAt || null)}</p>
                  </div>
                  <div>
                    <span className="dv-label">Status</span>
                    <p>{currentActiveCgmExpiry?.text || 'Not active'}</p>
                  </div>
                </div>
              </section>

              <div className="dv-summary-grid">
                <section className="dv-summary-card">
                  <span className="dv-label">Sensors used</span>
                  <strong className="dv-big-number">{sensorsUsedCount}</strong>
                  <p className="dv-support">Total CGM sensors recorded.</p>
                </section>

                <section className={`dv-summary-card dv-summary-card--${latestStatusTone}`}>
                  <span className="dv-label">Latest sensor status</span>
                  <strong className="dv-status-title">{latestStatusLabel}</strong>
                <p className="dv-support">
                  {latestCgm
                    ? `${latestCgm.deviceId ? `Sensor ${latestCgm.deviceId} • ` : ''}${latestCgmExpiry?.expiryDate ? `Ends ${formatDate(latestCgmExpiry.expiryDate)}` : `Started ${formatDate(latestCgm.sessionStartedAt)}`}`
                    : 'No CGM sensor records available.'}
                </p>
                </section>
              </div>
            </div>

            {latestCgm && (
              <section className="dv-focus-card">
                <div className="dv-focus-head">
                  <div>
                    <span className="dv-label">Latest sensor</span>
                    <h2>{latestCgm.deviceId || 'Unnamed sensor'}</h2>
                  </div>
                  <span className={`dv-chip dv-chip--${latestStatusTone}`}>{latestStatusLabel}</span>
                </div>

                <div className="dv-focus-grid">
                  <div>
                    <span className="dv-label">Session started</span>
                    <p>{formatDate(latestCgm.sessionStartedAt)}</p>
                  </div>
                  <div>
                    <span className="dv-label">Expected end</span>
                    <p>{formatDate(latestCgmExpiry?.expiryDate || latestCgm.expiresAt)}</p>
                  </div>
                  <div>
                    <span className="dv-label">Current state</span>
                    <p>{currentActiveCgm?.deviceId === latestCgm.deviceId ? 'This is the active sensor' : 'This was the most recent sensor used'}</p>
                  </div>
                </div>
              </section>
            )}

            <div className="dv-history-shell">
              <div className="dv-history-head">
                <span className="dv-history-title">Compact history</span>
                <div className="dv-filter-tabs" role="tablist" aria-label="Device filters">
                  {(['all', 'active', 'inactive'] as const).map((currentFilter) => (
                    <button
                      key={currentFilter}
                      className={`dv-filter-tab ${filter === currentFilter ? 'selected' : ''}`}
                      onClick={() => setFilter(currentFilter)}
                    >
                      {currentFilter.charAt(0).toUpperCase() + currentFilter.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="dv-history-inline">
                {filteredDevices.length === 0 ? (
                  <div className="dv-history-empty">No devices in this filter.</div>
                ) : (
                  filteredDevices.slice(0, 4).map((device, index) => {
                    const active = isDeviceActive(device);
                    const expiry = calculateExpiry(device.sessionStartedAt, device.tableSource);
                    return (
                      <div key={index} className="dv-history-pill">
                        <strong>{device.deviceId || getDeviceTypeLabel(device.deviceType)}</strong>
                        <span>{device.tableSource === 'cgm' ? (active ? 'Active' : 'Expired') : active ? 'Active' : 'Inactive'}</span>
                        <span>{device.tableSource === 'cgm' ? formatDate(expiry.expiryDate || device.expiresAt) : formatDate(device.mappedAt)}</span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default DevicesView;
