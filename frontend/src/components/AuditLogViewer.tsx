import { useEffect, useState } from 'react';
import { listAuditLog, AuditLogEntry } from '../services/auditLogAdminService';
import { ApiCallError } from '../services/apiClient';
import './SettingsManagement.css';

const PAGE_SIZE = 50;

function AuditLogViewer() {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset]);

  async function load(nextOffset: number) {
    setLoading(true);
    setError(null);
    try {
      const data = await listAuditLog(PAGE_SIZE, nextOffset);
      setEntries(data.entries);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load audit log');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="sm-section">
      <h2 className="sm-section-title">Audit Log</h2>
      {error && <div className="sm-error">{error}</div>}
      {loading ? (
        <div className="sm-loading">Loading audit log…</div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--r365-border)' }}>
                  <th style={{ padding: '8px 6px' }}>Time</th>
                  <th style={{ padding: '8px 6px' }}>Actor</th>
                  <th style={{ padding: '8px 6px' }}>Action</th>
                  <th style={{ padding: '8px 6px' }}>Resource</th>
                  <th style={{ padding: '8px 6px' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {entries.map(entry => (
                  <tr key={entry.id} style={{ borderBottom: '1px solid var(--r365-border-soft)' }}>
                    <td style={{ padding: '8px 6px', whiteSpace: 'nowrap' }}>{new Date(entry.occurred_at).toLocaleString()}</td>
                    <td style={{ padding: '8px 6px' }}>{entry.actor}</td>
                    <td style={{ padding: '8px 6px' }}>{entry.action}</td>
                    <td style={{ padding: '8px 6px' }}>
                      {entry.resource_type ? `${entry.resource_type}${entry.resource_id ? `:${entry.resource_id}` : ''}` : '—'}
                    </td>
                    <td style={{ padding: '8px 6px', fontFamily: 'monospace', fontSize: '0.72rem', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {entry.metadata ? JSON.stringify(entry.metadata) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: '0.8rem' }}>
            <button
              type="button"
              className="sm-save-btn"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <span>
              {total === 0 ? 'No entries' : `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}`}
            </span>
            <button
              type="button"
              className="sm-save-btn"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default AuditLogViewer;
