import React, { useState, useEffect } from 'react';
import './MedicationHistory.css';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';

interface MedicationHistoryProps {
  userId: number;
  medicationId?: number;
  medicationName?: string;
  onClose: () => void;
}

interface HistoryRecord {
  id: number;
  medication_name: string;
  dosage: string;
  frequency: string;
  medication_type: string;
  start_date: string;
  end_date: string | null;
  note: string | null;
  action_type: string;
  action_reason: string | null;
  action_by: string;
  action_at: string;
  status: number;
}

const MedicationHistory: React.FC<MedicationHistoryProps> = ({
  userId,
  medicationId,
  medicationName,
  onClose
}) => {
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchHistory();
  }, [userId, medicationId]);

  const fetchHistory = async () => {
    try {
      setLoading(true);
      const BACKEND_API_URL = API_CONFIG.BACKEND_API_URL;
      const url = medicationId
        ? apiUrl(BACKEND_API_URL, `/questionnaire/${userId}/medications/history?medication_id=${medicationId}`)
        : apiUrl(BACKEND_API_URL, `/questionnaire/${userId}/medications/history`);

      const data = await apiFetch<{ history: HistoryRecord[] }>(url);
      setHistory(data.history);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateStr: string | null): string => {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getActionIcon = (actionType: string): string => {
    switch (actionType) {
      case 'created':
        return '➕';
      case 'updated':
        return '✏️';
      case 'stopped':
        return '⛔';
      case 'reactivated':
        return '♻️';
      case 'paused':
        return '⏸';
      case 'resumed':
        return '▶️';
      default:
        return '📝';
    }
  };

  const getActionColor = (actionType: string): string => {
    switch (actionType) {
      case 'created':
        return '#10b981';
      case 'updated':
        return '#3b82f6';
      case 'stopped':
        return '#ef4444';
      case 'reactivated':
        return '#8b5cf6';
      case 'paused':
        return '#f59e0b';
      case 'resumed':
        return '#06b6d4';
      default:
        return '#6b7280';
    }
  };

  return (
    <div className="history-overlay">
      <div className="history-container">
        <div className="history-header">
          <div>
            <h2>Medication History</h2>
            {medicationName && <p className="history-subtitle">{medicationName}</p>}
          </div>
          <button className="close-btn" onClick={onClose}>
            &times;
          </button>
        </div>

        <div className="history-content">
          {loading && (
            <div className="history-loading">
              <div className="spinner"></div>
              <p>Loading history...</p>
            </div>
          )}

          {error && (
            <div className="history-error">
              <p>{error}</p>
            </div>
          )}

          {!loading && !error && history.length === 0 && (
            <div className="history-empty">
              <p>No history found for this medication.</p>
            </div>
          )}

          {!loading && !error && history.length > 0 && (
            <div className="history-timeline">
              {history.map((record) => (
                <div key={record.id} className="history-record">
                  <div
                    className="history-icon"
                    style={{ backgroundColor: getActionColor(record.action_type) }}
                  >
                    {getActionIcon(record.action_type)}
                  </div>
                  <div className="history-details">
                    <div className="history-action">
                      <span className="action-type">{record.action_type.toUpperCase()}</span>
                      <span className="action-time">{formatDate(record.action_at)}</span>
                    </div>
                    <div className="history-info">
                      <p className="med-name">{record.medication_name}</p>
                      <div className="med-details">
                        <span>Dosage: {record.dosage}</span>
                        <span>•</span>
                        <span>Frequency: {record.frequency}</span>
                        <span>•</span>
                        <span>Type: {record.medication_type}</span>
                      </div>
                      <div className="med-dates">
                        <span>Start: {formatDate(record.start_date)}</span>
                        {record.end_date && (
                          <>
                            <span>→</span>
                            <span>End: {formatDate(record.end_date)}</span>
                          </>
                        )}
                      </div>
                      {record.note && (
                        <p className="med-note">
                          <strong>Note:</strong> {record.note}
                        </p>
                      )}
                      {record.action_reason && (
                        <p className="action-reason">
                          <strong>Reason:</strong> {record.action_reason}
                        </p>
                      )}
                      <p className="action-by">By: {record.action_by}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="history-footer">
          <button onClick={onClose} className="btn-close">Close</button>
        </div>
      </div>
    </div>
  );
};

export default MedicationHistory;
