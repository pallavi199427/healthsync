import { useState, useEffect } from 'react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import MedicationForm from './MedicationForm';
import MedicationHistory from './MedicationHistory';
import './QuestionnaireView.css';
import './QuestionnaireView-table.css';


interface QuestionnaireResponse {
  id: number;
  user_id: number;
  topic_id: number;
  topic_name: string;
  topic_order: number;
  question_id: number;
  question: string;
  optional_type: string;
  optionals: string | null;
  question_order: number;
  answer_id: number | null;
  answer: string | null;
  dha_id: number | null;
  synced_at: string;
}

interface Medication {

  id: number;
  user_id: number;
  medication_id: number;
  medication_name: string;
  dosage: string;
  frequency: string;
  medication_type: string;
  start_date: string;
  end_date: string;
  note: string;
  created_by: string;
  creator_id: number;
  role_id: number;
  progress: string;
  status: number;
  api_created_at: string;
  created_at: string;
  updated_at: string;
  synced_at: string;
  is_user_created?: boolean;
  stopped_reason?: string | null;
  stopped_at?: string | null;
  stopped_by?: string | null;
  is_paused?: boolean;
  paused_reason?: string | null;
  paused_at?: string | null;
  paused_by?: string | null;
  pause_until?: string | null;
}

interface QuestionnaireViewProps {
  userId: string | number;
  onBack: () => void;
  currentUserName?: string;
  currentUserRole?: 'health_coach' | 'doctor' | 'dha_admin' | 'program_admin' | 'technical_admin';
  patientName?: string;
}

function QuestionnaireView({ userId, onBack, currentUserName: propsUserName, currentUserRole, patientName }: QuestionnaireViewProps) {
  const [responses, setResponses] = useState<QuestionnaireResponse[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'questionnaire' | 'medications'>('questionnaire');


  // New state for medication management
  const [showMedicationForm, setShowMedicationForm] = useState(false);
  const [editingMedication, setEditingMedication] = useState<Medication | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyMedicationId, setHistoryMedicationId] = useState<number | undefined>(undefined);
  const [historyMedicationName, setHistoryMedicationName] = useState<string | undefined>(undefined);

  // Inline confirmation / reason-input state (replaces window.prompt / window.confirm)
  type PendingAction =
    | { type: 'stop'; medication: Medication }
    | { type: 'pause'; medication: Medication }
    | { type: 'confirm_reactivate'; medication: Medication }
    | { type: 'confirm_delete'; medication: Medication }
    | { type: 'confirm_resume'; medication: Medication };
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [pendingReason, setPendingReason] = useState('');
  const [pendingPauseUntil, setPendingPauseUntil] = useState('');

  // Determine who is creating the medication:
  // - If propsUserName is provided and has a role (doctor/health_coach), use their name
  // - If no props provided (patient viewing their own data), use patient's name with "(Self)" suffix
  const defaultCreatorName = propsUserName && currentUserRole
    ? propsUserName
    : patientName
      ? `${patientName} (Self)`
      : 'Self';

  useEffect(() => {
    loadData();
  }, [userId]);

  const loadData = async () => {
    setLoading(true);
    try {
      const qData = await apiFetch<{ responses?: QuestionnaireResponse[] }>(apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}`));
      setResponses(qData.responses || []);
    } catch (err) {
      console.warn('Questionnaire responses unavailable', err);
    }
    try {
      const mData = await apiFetch<{ medications?: Medication[] }>(apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications`));
      setMedications(mData.medications || []);
    } catch (err) {
      console.warn('Medication list unavailable', err);
    }
    setLoading(false);
  };



  const handleAddMedication = () => {
    setEditingMedication(null);
    setShowMedicationForm(true);
  };

  const handleEditMedication = (medication: Medication) => {
    setEditingMedication(medication);
    setShowMedicationForm(true);
  };

  const handleMedicationFormSuccess = async () => {
    setShowMedicationForm(false);
    setEditingMedication(null);
    await loadData();
    setSuccessMessage(editingMedication ? 'Medication updated successfully!' : 'Medication added successfully!');
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  const handleStopMedication = (medication: Medication) => {
    setPendingReason('');
    setPendingAction({ type: 'stop', medication });
  };

  const handleReactivateMedication = (medication: Medication) => {
    setPendingAction({ type: 'confirm_reactivate', medication });
  };

  const handleDeleteMedication = (medication: Medication) => {
    setPendingAction({ type: 'confirm_delete', medication });
  };

  const handlePauseMedication = (medication: Medication) => {
    setPendingReason('');
    setPendingPauseUntil('');
    setPendingAction({ type: 'pause', medication });
  };

  const handleResumeMedication = (medication: Medication) => {
    setPendingAction({ type: 'confirm_resume', medication });
  };

  const handlePendingConfirm = async () => {
    if (!pendingAction) return;
    const { medication } = pendingAction;
    const dismiss = () => setPendingAction(null);
    try {
      switch (pendingAction.type) {
        case 'stop':
          await apiFetch(
            apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications/${medication.id}/stop`),
            { method: 'POST', body: JSON.stringify({ stopped_by: propsUserName, stopped_reason: pendingReason || null }) }
          );
          setSuccessMessage(`Successfully stopped ${medication.medication_name}`);
          break;
        case 'pause':
          await apiFetch(
            apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications/${medication.id}/pause`),
            { method: 'POST', body: JSON.stringify({ paused_by: propsUserName, paused_reason: pendingReason || null, pause_until: pendingPauseUntil || null }) }
          );
          setSuccessMessage(`Successfully paused ${medication.medication_name}`);
          break;
        case 'confirm_reactivate':
          await apiFetch(
            apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications/${medication.id}/reactivate`),
            { method: 'POST', body: JSON.stringify({ reactivated_by: propsUserName }) }
          );
          setSuccessMessage(`Successfully reactivated ${medication.medication_name}`);
          break;
        case 'confirm_delete':
          await apiFetch(
            apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications/${medication.id}`),
            { method: 'DELETE' }
          );
          setSuccessMessage(`Successfully deleted ${medication.medication_name}`);
          break;
        case 'confirm_resume':
          await apiFetch(
            apiUrl(API_CONFIG.BACKEND_API_URL, `/questionnaire/${userId}/medications/${medication.id}/resume`),
            { method: 'POST', body: JSON.stringify({ resumed_by: propsUserName }) }
          );
          setSuccessMessage(`Successfully resumed ${medication.medication_name}`);
          break;
      }
      await loadData();
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err: any) {
      setError(err.message || 'Action failed');
    } finally {
      dismiss();
    }
  };

  const handleViewHistory = (medication?: Medication) => {
    if (medication) {
      setHistoryMedicationId(medication.id);
      setHistoryMedicationName(medication.medication_name);
    } else {
      setHistoryMedicationId(undefined);
      setHistoryMedicationName(undefined);
    }
    setShowHistory(true);
  };



  if (loading) {
    return (
      <div className="qv-page">
        <div className="qv-hero">
          <button className="qv-back-btn" onClick={onBack}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            Back to Patient
          </button>
          <div className="qv-hero-title"><h1>Medications</h1><p>Patient medication and supplement management</p></div>
        </div>
        <div className="qv-loading"><div className="qv-spinner"/><span>Loading...</span></div>
      </div>
    );
  }

  return (
    <div className="qv-page">

      {/* ── Hero ── */}
      <div className="qv-hero">
        <button className="qv-back-btn" onClick={onBack}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          Back to Patient
        </button>
        <div className="qv-hero-title">
          <h1>Medications</h1>
          <p>Patient medication and supplement management</p>
        </div>
      </div>

      {/* ── Messages ── */}
      {error && (
        <div className="qv-banner qv-banner--error">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          {error}
          <button className="qv-banner-close" onClick={() => setError(null)}>✕</button>
        </div>
      )}
      {successMessage && (
        <div className="qv-banner qv-banner--success">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          {successMessage}
        </div>
      )}


      {/* ── Inline action confirm / reason panel ── */}
      {pendingAction && (
        <div className="qv-banner qv-banner--error" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.5rem' }}>
          {(pendingAction.type === 'stop') && (
            <>
              <strong>Stop {pendingAction.medication.medication_name}</strong>
              <input
                className="qv-inline-input"
                placeholder="Reason (optional)"
                value={pendingReason}
                onChange={e => setPendingReason(e.target.value)}
                style={{ width: '100%', padding: '0.4rem 0.6rem', borderRadius: 6, border: '1px solid #FCA5A5', fontSize: 13 }}
              />
            </>
          )}
          {(pendingAction.type === 'pause') && (
            <>
              <strong>Pause {pendingAction.medication.medication_name}</strong>
              <input
                className="qv-inline-input"
                placeholder="Reason (optional)"
                value={pendingReason}
                onChange={e => setPendingReason(e.target.value)}
                style={{ width: '100%', padding: '0.4rem 0.6rem', borderRadius: 6, border: '1px solid #FCA5A5', fontSize: 13 }}
              />
              <input
                className="qv-inline-input"
                type="date"
                placeholder="Resume date (optional)"
                value={pendingPauseUntil}
                onChange={e => setPendingPauseUntil(e.target.value)}
                style={{ padding: '0.4rem 0.6rem', borderRadius: 6, border: '1px solid #FCA5A5', fontSize: 13 }}
              />
            </>
          )}
          {pendingAction.type === 'confirm_reactivate' && (
            <strong>Reactivate {pendingAction.medication.medication_name}?</strong>
          )}
          {pendingAction.type === 'confirm_delete' && (
            <strong>Delete {pendingAction.medication.medication_name}? This cannot be undone.</strong>
          )}
          {pendingAction.type === 'confirm_resume' && (
            <strong>Resume {pendingAction.medication.medication_name}?</strong>
          )}
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button className="qv-btn qv-btn--danger" onClick={handlePendingConfirm}>Confirm</button>
            <button className="qv-btn qv-btn--ghost" onClick={() => setPendingAction(null)}>Cancel</button>
          </div>
        </div>
      )}

      {/* ── Tab Bar ── */}
      <div className="qv-tabs">
        <button className={`qv-tab${activeTab === 'questionnaire' ? ' qv-tab--active' : ''}`} onClick={() => setActiveTab('questionnaire')}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          Questionnaire
          <span className="qv-tab-badge">{responses.length}</span>
        </button>
        <button className={`qv-tab${activeTab === 'medications' ? ' qv-tab--active' : ''}`} onClick={() => setActiveTab('medications')}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
          Medications
          <span className="qv-tab-badge">{medications.filter(m => m.role_id === 1).length}</span>
        </button>
      </div>

      {/* ── Questionnaire Panel ── */}
      {activeTab === 'questionnaire' && (
        <div className="qv-panel">
          {responses.length === 0 ? (
            <div className="qv-empty">
              <div className="qv-empty-icon">
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
              </div>
              <h3 className="qv-empty-title">No Questionnaire Data</h3>
              <p className="qv-empty-sub">Patient questionnaire responses will appear here once recorded in the system.</p>
            </div>
          ) : (
            <div className="qv-q-table-wrap">
              <div className="qv-col-header">
                <span className="qv-col-h qv-col-h--num">#</span>
                <span className="qv-col-h qv-col-h--topic">Topic</span>
                <span className="qv-col-h qv-col-h--question">Question</span>
                <span className="qv-col-h qv-col-h--answer">Answer</span>
                <span className="qv-col-h qv-col-h--date">Recorded</span>
              </div>
              <div className="qv-rows">
                {responses.map((r, idx) => {
                  const options = r.optionals ? r.optionals.split(',').map(o => o.trim()) : [];
                  const answersLower = r.answer ? r.answer.toLowerCase().trim().split(',').map(a => a.trim()) : [];

                  return (
                    <div key={r.id} className="qv-row">
                      <span className="qv-cell qv-cell--num">{idx + 1}</span>
                      <span className="qv-cell qv-cell--topic">
                        <span className="qv-topic-pill">{r.topic_name}</span>
                      </span>
                      <span className="qv-cell qv-cell--question">{r.question}</span>
                      <span className="qv-cell qv-cell--answer">
                        {options.length > 0 ? (
                          <div className="qv-options-grid">
                            {options.map((label, i) => {
                              const sel = answersLower.includes(label.toLowerCase()) || (r.answer && r.answer.toLowerCase().trim() === label.toLowerCase());
                              return (
                                <div key={label} className={`qv-opt ${sel ? 'qv-opt--yes' : 'qv-opt--no'}`}>
                                  <span className={`qv-opt-dot ${sel ? 'qv-opt-dot--yes' : 'qv-opt-dot--no'}`}>
                                    {sel
                                      ? <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                                      : <svg width="5" height="5" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>
                                    }
                                  </span>
                                  <span className="qv-opt-label">{label}</span>
                                </div>
                              );
                            })}
                            {(!r.answer || r.answer.trim() === '') && (
                              <div className="qv-opt-unanswered">Not answered</div>
                            )}
                          </div>
                        ) : r.answer ? (
                          <div className="qv-freetext-ans">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                            {r.answer}
                          </div>
                        ) : (
                          <div className="qv-opt-unanswered">Not answered</div>
                        )}
                      </span>
                      <span className="qv-cell qv-cell--date">
                        {r.synced_at ? new Date(r.synced_at).toLocaleDateString('en-GB', {day:'2-digit', month:'short', year:'numeric'}) : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Medications Panel ── */}
      {activeTab === 'medications' && (
        <div className="qv-panel">

          <div className="qv-med-toolbar">
            <button className="qv-add-med-btn" onClick={handleAddMedication}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Medication
            </button>
            <button className="qv-hist-btn" onClick={() => handleViewHistory()}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              View All History
            </button>
          </div>

          {medications.filter(m => m.role_id === 1).length === 0 ? (
            <div className="qv-empty">
              <div className="qv-empty-icon">
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
              </div>
              <h3 className="qv-empty-title">No Medications Recorded</h3>
              <p className="qv-empty-sub">Add medications manually to track the patient's current medication plan.</p>
              <button className="qv-cta-btn" onClick={handleAddMedication}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                Add Medication
              </button>
            </div>
          ) : (
            <div className="qv-med-table-wrap">
              <table className="qv-med-table">
                <thead>
                  <tr>
                    <th>Medication</th>
                    <th>Type</th>
                    <th>Dosage</th>
                    <th>Frequency</th>
                    <th>Duration</th>
                    <th>Status</th>
                    <th>Recorded By</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {medications.filter(m => m.role_id === 1).map((med) => (
                    <tr key={med.id} className={med.status !== 1 ? 'qv-med-row--inactive' : ''}>
                      <td>
                        <div className="qv-med-name-cell">
                          <div className="qv-med-dot" style={{background: med.status === 1 ? '#10B981' : '#94A3B8'}}/>
                          <div>
                            <div className="qv-med-name">{med.medication_name}</div>
                            {med.note && <div className="qv-med-note" title={med.note}>{med.note.length > 35 ? med.note.slice(0,35)+'…' : med.note}</div>}
                          </div>
                        </div>
                      </td>
                      <td><span className={`qv-type-badge qv-type--${med.medication_type.toLowerCase()}`}>{med.medication_type}</span></td>
                      <td className="qv-td-muted">{med.dosage}</td>
                      <td className="qv-td-muted">{med.frequency}</td>
                      <td>
                        <div className="qv-duration">
                          <span>{new Date(med.start_date).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})}</span>
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
                          <span>{med.end_date ? new Date(med.end_date).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : 'Ongoing'}</span>
                        </div>
                      </td>
                      <td>
                        <div className="qv-status-stack">
                          <span className={`qv-status-pill qv-status--${med.status===1?'active':'inactive'}`}>{med.status===1?'Active':'Inactive'}</span>
                          {med.is_paused && <span className="qv-status-pill qv-status--paused">Paused</span>}
                          {med.is_user_created && <span className="qv-status-pill qv-status--user">Self-reported</span>}
                          {med.stopped_reason && <div className="qv-stop-reason" title={med.stopped_reason}>{med.stopped_reason.slice(0,28)}{med.stopped_reason.length>28?'…':''}</div>}
                        </div>
                      </td>
                      <td className="qv-td-muted">{med.created_by}</td>
                      <td>
                        <div className="qv-action-row">
                          <button className="qv-act-btn" onClick={() => handleViewHistory(med)} title="History">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                          </button>
                          {med.status === 1 ? (
                            <>
                              <button className="qv-act-btn" onClick={() => handleEditMedication(med)} title="Edit">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                              </button>
                              {med.is_paused ? (
                                <button className="qv-act-btn qv-act-btn--green" onClick={() => handleResumeMedication(med)} title="Resume">
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                                </button>
                              ) : (
                                <button className="qv-act-btn qv-act-btn--amber" onClick={() => handlePauseMedication(med)} title="Pause">
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                                </button>
                              )}
                              <button className="qv-act-btn qv-act-btn--red" onClick={() => handleStopMedication(med)} title="Stop">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>
                              </button>
                            </>
                          ) : (
                            <button className="qv-act-btn qv-act-btn--green" onClick={() => handleReactivateMedication(med)} title="Reactivate">
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                            </button>
                          )}
                          {med.is_user_created && (
                            <button className="qv-act-btn qv-act-btn--red" onClick={() => handleDeleteMedication(med)} title="Delete">
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showMedicationForm && (

        <MedicationForm
          userId={Number(userId)}
          medication={editingMedication || undefined}
          onSuccess={handleMedicationFormSuccess}
          onCancel={() => { setShowMedicationForm(false); setEditingMedication(null); }}
          defaultCreatorName={defaultCreatorName}
        />
      )}

      {showHistory && (
        <MedicationHistory
          userId={Number(userId)}
          medicationId={historyMedicationId}
          medicationName={historyMedicationName}
          onClose={() => setShowHistory(false)}
        />
      )}
    </div>
  );
}

export default QuestionnaireView;
