import { useEffect, useState, useRef } from 'react';
import { fetchClinicalAlerts, updateClinicalAlert, type ClinicalAlert } from '../../services/clinicalService';
import { logger } from '../../utils/logger';
import './ProactiveAlerts.css';

export function ProactiveAlerts({ userId, currentUserName = 'doctor' }: { userId: string; currentUserName?: string }) {
  const [alerts, setAlerts] = useState<ClinicalAlert[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function checkAlerts() {
      try {
        setAlerts(await fetchClinicalAlerts(userId));
      } catch (err) {
        logger.error('Failed to fetch clinical alerts:', err);
        setAlerts([]);
      }
    }
    checkAlerts();
  }, [userId]);

  // Click outside to close
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const criticalCount = alerts.filter(a => a.severity === 'emergency' || a.severity === 'urgent').length;
  const unreadCount = alerts.length;

  const handleAlertAction = async (alertId: number, action: 'acknowledge' | 'resolve' | 'dismiss') => {
    await updateClinicalAlert(alertId, action, currentUserName);
    setAlerts(current => action === 'acknowledge'
      ? current.map(a => a.id === alertId ? { ...a, status: 'acknowledged' } : a)
      : current.filter(a => a.id !== alertId)
    );
  };

  return (
    <div className="pa-container" ref={dropdownRef}>
      <button 
        className={`pa-bell-btn ${criticalCount > 0 ? 'pa-bell-pulse' : ''}`}
        onClick={() => setIsOpen(!isOpen)}
        title="Clinical Alerts"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
        {unreadCount > 0 && (
          <span className={`pa-badge ${criticalCount > 0 ? 'pa-badge-critical' : 'pa-badge-warning'}`}>
            {unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="pa-dropdown">
          <div className="pa-drop-header">
            <h4>Needs Attention</h4>
            <span className="pa-drop-count">{alerts.length} Insights</span>
          </div>
          
          <div className="pa-alert-list">
            {alerts.length === 0 ? (
              <div className="pa-empty">
                Stable Patient. No critical alerts.
              </div>
            ) : (
              alerts.map(alert => (
                <div key={alert.id} className={`pa-alert-item pa-type-${mapSeverity(alert.severity)}`}>
                  <div className="pa-alert-icon">
                    {alert.severity === 'emergency' || alert.severity === 'urgent' ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    ) : alert.severity === 'warning' ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                    )}
                  </div>
                  <div className="pa-alert-content">
                    <div className="pa-alert-title">{alert.title}</div>
                    <div className="pa-alert-desc">{alert.message}</div>
                    <div className="pa-alert-actions">
                      {alert.status === 'active' && (
                        <button onClick={() => handleAlertAction(alert.id, 'acknowledge')}>Acknowledge</button>
                      )}
                      <button onClick={() => handleAlertAction(alert.id, 'resolve')}>Resolve</button>
                      <button onClick={() => handleAlertAction(alert.id, 'dismiss')}>Dismiss</button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="pa-drop-footer">
            <button className="pa-mark-btn" onClick={async () => {
              await Promise.all(alerts.map(a => updateClinicalAlert(a.id, 'acknowledge', currentUserName)));
              setAlerts(alerts.map(a => ({ ...a, status: 'acknowledged' })));
              setIsOpen(false);
            }}>Mark all acknowledged</button>
          </div>
        </div>
      )}
    </div>
  );
}

function mapSeverity(severity: ClinicalAlert['severity']): 'critical' | 'warning' | 'info' {
  if (severity === 'emergency' || severity === 'urgent') return 'critical';
  if (severity === 'warning') return 'warning';
  return 'info';
}
