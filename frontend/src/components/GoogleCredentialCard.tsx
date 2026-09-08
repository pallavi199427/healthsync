import { useEffect, useState } from 'react';
import {
  getGoogleCredentialStatus,
  updateGoogleCredential,
  GoogleCredentialStatus,
} from '../services/googleCredentialAdminService';
import { ApiCallError } from '../services/apiClient';
import './SettingsManagement.css';

function GoogleCredentialCard() {
  const [status, setStatus] = useState<GoogleCredentialStatus | null>(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void loadStatus();
  }, []);

  async function loadStatus() {
    setLoading(true);
    setError(null);
    try {
      setStatus(await getGoogleCredentialStatus());
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load credential status');
    } finally {
      setLoading(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await updateGoogleCredential(draft);
      setStatus(updated);
      setDraft('');
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to save credential');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sm-section">
      <h2 className="sm-section-title">Google Calendar Credential</h2>
      <div className="sm-fields">
        <div className="sm-field" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <div className="sm-field-label">
            <p className="sm-field-description">
              {loading
                ? 'Loading status…'
                : status?.configured
                  ? `Configured — last updated ${new Date(status.updated_at!).toLocaleString()} by ${status.updated_by}`
                  : 'Not configured — falling back to server .env credentials, if any.'}
            </p>
            <p className="sm-field-description">
              Paste the full Google service-account JSON key below to rotate the credential used for appointment
              scheduling. The current value is never shown here once saved.
            </p>
          </div>
          <textarea
            className="sm-input"
            style={{ minHeight: 120, width: '100%', fontFamily: 'monospace', fontSize: '0.8rem' }}
            placeholder='{"type": "service_account", ...}'
            value={draft}
            disabled={saving}
            onChange={e => {
              setDraft(e.target.value);
              setSaved(false);
            }}
          />
          <div>
            <button
              type="button"
              className="sm-save-btn"
              disabled={saving || !draft.trim()}
              onClick={() => void handleSave()}
            >
              {saving ? 'Saving…' : saved ? 'Saved ✓' : 'Save'}
            </button>
          </div>
          {error && <div className="sm-error">{error}</div>}
        </div>
      </div>
    </div>
  );
}

export default GoogleCredentialCard;
