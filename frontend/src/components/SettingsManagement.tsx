import { useEffect, useState } from 'react';
import { listSettings, updateSetting, SettingItem } from '../services/settingsAdminService';
import { ApiCallError } from '../services/apiClient';
import GoogleCredentialCard from './GoogleCredentialCard';
import AuditLogViewer from './AuditLogViewer';
import './SettingsManagement.css';

// Mirrors the section grouping in the backend's EDITABLE_SETTINGS_METADATA —
// kept here purely for display ordering, not enforced (the backend is the
// source of truth for which keys exist and are editable).
const SECTION_ORDER = [
  'Email & Branding',
  'Feature Switches',
  'Payments & Storage',
  'AI Models',
  'Cognito (Patient Login)',
];

// The backend doesn't return a section per item today — derive it from a
// small local map keyed by field name, since the grouping is purely a
// display concern. If a new field is added on the backend without an entry
// here, it falls into "Other" rather than being silently dropped.
const SECTION_BY_KEY: Record<string, string> = {
  COMPANY_NAME: 'Email & Branding',
  SUPPORT_EMAIL: 'Email & Branding',
  FROM_EMAIL: 'Email & Branding',
  ADMIN_EMAIL: 'Email & Branding',
  EMAIL_VERIFICATION_ENABLED: 'Feature Switches',
  FRONTEND_BASE_URL: 'Feature Switches',
  RAZORPAY_KEY_ID: 'Payments & Storage',
  S3_BUCKET_NAME: 'Payments & Storage',
  DEFAULT_BLOOD_TEST_VENDOR: 'Payments & Storage',
  DEFAULT_BLOOD_TEST_SEQUENCE: 'Payments & Storage',
  VOICEGLUCO_OPENAI_MODEL: 'AI Models',
  VOICEGLUCO_GEMINI_MODEL: 'AI Models',
  COGNITO_USER_POOL_ID: 'Cognito (Patient Login)',
  COGNITO_REGION: 'Cognito (Patient Login)',
  COGNITO_APP_CLIENT_ID: 'Cognito (Patient Login)',
};

function groupBySection(items: SettingItem[]): { section: string; items: SettingItem[] }[] {
  const bySection = new Map<string, SettingItem[]>();
  for (const item of items) {
    const section = SECTION_BY_KEY[item.key] || 'Other';
    if (!bySection.has(section)) bySection.set(section, []);
    bySection.get(section)!.push(item);
  }
  const orderedSections = [...SECTION_ORDER, ...[...bySection.keys()].filter(s => !SECTION_ORDER.includes(s))];
  return orderedSections
    .filter(section => bySection.has(section))
    .map(section => ({ section, items: bySection.get(section)! }));
}

function SettingsManagement() {
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string | number | boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  useEffect(() => {
    void loadSettings();
  }, []);

  async function loadSettings() {
    setLoading(true);
    setError(null);
    try {
      const data = await listSettings();
      setSettings(data);
      setDrafts(Object.fromEntries(data.map(item => [item.key, item.value])));
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }

  function handleDraftChange(key: string, value: string | number | boolean) {
    setDrafts(prev => ({ ...prev, [key]: value }));
    setSavedKey(null);
  }

  async function handleSave(item: SettingItem) {
    setSavingKey(item.key);
    setError(null);
    setSavedKey(null);
    try {
      const updated = await updateSetting(item.key, drafts[item.key]);
      setSettings(prev => prev.map(s => (s.key === updated.key ? updated : s)));
      setDrafts(prev => ({ ...prev, [updated.key]: updated.value }));
      setSavedKey(updated.key);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to save setting');
    } finally {
      setSavingKey(null);
    }
  }

  const sections = groupBySection(settings);

  return (
    <div className="sm-shell">
      <header className="sm-header">
        <div>
          <h1 className="ps-page-title">Settings</h1>
          <p className="sm-subtitle">App-wide configuration — changes take effect immediately, no restart needed</p>
        </div>
      </header>

      {error && <div className="sm-error">{error}</div>}

      <GoogleCredentialCard />
      <AuditLogViewer />

      {loading ? (
        <div className="sm-loading">Loading settings…</div>
      ) : (
        sections.map(({ section, items }) => (
          <div key={section} className="sm-section">
            <h2 className="sm-section-title">{section}</h2>
            <div className="sm-fields">
              {items.map(item => {
                const draft = drafts[item.key];
                const dirty = draft !== item.value;
                const busy = savingKey === item.key;
                return (
                  <div key={item.key} className="sm-field">
                    <div className="sm-field-label">
                      <label htmlFor={item.key}>{item.label}</label>
                      <p className="sm-field-description">{item.description}</p>
                    </div>
                    <div className="sm-field-control">
                      {item.type === 'boolean' ? (
                        <button
                          type="button"
                          id={item.key}
                          className={`sm-toggle ${draft ? 'sm-toggle-on' : 'sm-toggle-off'}`}
                          disabled={busy}
                          onClick={() => handleDraftChange(item.key, !draft)}
                        >
                          {draft ? 'On' : 'Off'}
                        </button>
                      ) : (
                        <input
                          id={item.key}
                          type={item.type === 'integer' ? 'number' : 'text'}
                          className="sm-input"
                          value={draft as string | number}
                          disabled={busy}
                          onChange={e =>
                            handleDraftChange(
                              item.key,
                              item.type === 'integer' ? Number(e.target.value) : e.target.value,
                            )
                          }
                        />
                      )}
                      <button
                        type="button"
                        className="sm-save-btn"
                        disabled={busy || !dirty}
                        onClick={() => void handleSave(item)}
                      >
                        {busy ? 'Saving…' : savedKey === item.key ? 'Saved ✓' : 'Save'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export default SettingsManagement;
