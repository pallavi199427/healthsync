import React, { useState, useEffect } from 'react';
import './MedicationForm.css';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';

interface MedicationFormProps {
  userId: number;
  medication?: any;
  onSuccess: () => void;
  onCancel: () => void;
  defaultCreatorName: string;
}

const TYPES = ['Medication', 'Supplement'];
const FREQ_PRESETS = ['1-0-0', '0-0-1', '1-0-1', '1-1-1', 'Once daily', 'Twice daily', 'As needed'];

const MedicationForm: React.FC<MedicationFormProps> = ({
  userId, medication, onSuccess, onCancel, defaultCreatorName
}) => {
  const isEditing = !!medication;

  const [formData, setFormData] = useState({
    medication_name: '',
    medication_type: 'Medication',
    dosage: '',
    frequency: '',
    start_date: '',
    end_date: '',
    note: '',
  });
  const [creatorName, setCreatorName] = useState(defaultCreatorName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (medication) {
      setFormData({
        medication_name: medication.medication_name || '',
        medication_type: medication.medication_type || 'Medication',
        dosage: medication.dosage || '',
        frequency: medication.frequency || '',
        start_date: medication.start_date ? medication.start_date.slice(0, 10) : '',
        end_date: medication.end_date ? medication.end_date.slice(0, 10) : '',
        note: medication.note || '',
      });
    }
  }, [medication]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      let url = apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications`);
      let method = 'POST';
      let body: any = { ...formData, created_by: creatorName.trim() || defaultCreatorName };
      if (isEditing) {
        url = apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications/${medication.id}`);
        method = 'PUT';
        const { created_by, ...updateData } = body;
        body = updateData;
      }
      await apiFetch(url, { method, body: JSON.stringify(body) });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mf-overlay" onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="mf-modal">

        {/* Header */}
        <div className="mf-header">
          <div className="mf-header-left">
            <div className="mf-header-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
              </svg>
            </div>
            <div>
              <h2 className="mf-title">{isEditing ? 'Edit' : 'Add'} Medication</h2>
              <p className="mf-subtitle">Clinical medication &amp; supplement record</p>
            </div>
          </div>
          <button className="mf-close" onClick={onCancel} disabled={loading} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mf-body">

          {error && (
            <div className="mf-error">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              {error}
            </div>
          )}

          {/* Type toggle */}
          <div className="mf-field">
            <label className="mf-label">Type <span className="mf-req">*</span></label>
            <div className="mf-type-pills">
              {TYPES.map(t => (
                <button
                  key={t}
                  type="button"
                  className={`mf-type-pill${formData.medication_type === t ? ' mf-type-pill--active' : ''}`}
                  onClick={() => setFormData(p => ({ ...p, medication_type: t }))}
                  disabled={loading}
                >
                  {t === 'Medication'
                    ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><line x1="8.5" y1="8.5" x2="15.5" y2="15.5"/></svg>
                    : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M2 12h20"/></svg>
                  }
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Name */}
          <div className="mf-field">
            <label className="mf-label" htmlFor="medication_name">Name <span className="mf-req">*</span></label>
            <input
              className="mf-input"
              type="text"
              id="medication_name"
              name="medication_name"
              value={formData.medication_name}
              onChange={handleChange}
              placeholder="e.g., Aspirin, Metformin, Vitamin D"
              required
              disabled={loading}
              autoComplete="off"
            />
          </div>

          {/* Dosage + Frequency */}
          <div className="mf-row">
            <div className="mf-field">
              <label className="mf-label" htmlFor="dosage">Dosage <span className="mf-req">*</span></label>
              <input
                className="mf-input"
                type="text"
                id="dosage"
                name="dosage"
                value={formData.dosage}
                onChange={handleChange}
                placeholder="75mg, 1000IU, 500mL"
                required
                disabled={loading}
              />
            </div>
            <div className="mf-field">
              <label className="mf-label" htmlFor="frequency">Frequency <span className="mf-req">*</span></label>
              <input
                className="mf-input"
                type="text"
                id="frequency"
                name="frequency"
                value={formData.frequency}
                onChange={handleChange}
                placeholder="1-0-1, Once daily…"
                required
                disabled={loading}
                list="freq-presets"
              />
              <datalist id="freq-presets">
                {FREQ_PRESETS.map(p => <option key={p} value={p}/>)}
              </datalist>
            </div>
          </div>

          {/* Start + End dates */}
          <div className="mf-row">
            <div className="mf-field">
              <label className="mf-label" htmlFor="start_date">Start Date <span className="mf-req">*</span></label>
              <input className="mf-input" type="date" id="start_date" name="start_date" value={formData.start_date} onChange={handleChange} required disabled={loading}/>
            </div>
            <div className="mf-field">
              <label className="mf-label" htmlFor="end_date">
                End Date
                <span className="mf-optional">optional — leave blank if ongoing</span>
              </label>
              <input className="mf-input" type="date" id="end_date" name="end_date" value={formData.end_date} onChange={handleChange} disabled={loading}/>
            </div>
          </div>

          {/* Notes */}
          <div className="mf-field">
            <label className="mf-label" htmlFor="note">Clinical Notes <span className="mf-optional">optional</span></label>
            <textarea
              className="mf-input mf-textarea"
              id="note"
              name="note"
              value={formData.note}
              onChange={handleChange}
              placeholder="Special instructions, timing, contraindications…"
              rows={3}
              disabled={loading}
            />
          </div>

          {/* Created By */}
          {!isEditing && (
            <div className="mf-field">
              <label className="mf-label" htmlFor="creator_name">Recorded By <span className="mf-req">*</span></label>
              <input
                className="mf-input"
                type="text"
                id="creator_name"
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                placeholder="Clinician name"
                required
                disabled={loading}
              />
            </div>
          )}

          {/* Footer actions */}
          <div className="mf-footer">
            <button type="button" className="mf-btn-cancel" onClick={onCancel} disabled={loading}>Cancel</button>
            <button type="submit" className="mf-btn-submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="mf-spinner"/>
                  {isEditing ? 'Updating…' : 'Adding…'}
                </>
              ) : (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    {isEditing
                      ? <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></>
                      : <><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></>
                    }
                  </svg>
                  {isEditing ? 'Update Medication' : 'Add Medication'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default MedicationForm;
