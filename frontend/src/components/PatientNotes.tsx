import { useState, useEffect, useRef } from 'react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from '../services/apiClient';
import './PatientNotes.css';

interface Note {
  id: number;
  user_id: number;
  note_type: string;
  title: string | null;
  content: string;
  tags: string | null;
  priority: string;
  created_by: string;
  created_at: string;
  updated_by: string | null;
  updated_at: string | null;
  is_deleted: boolean;
  deleted_by: string | null;
  deleted_at: string | null;
}

interface PatientNotesProps {
  userId: string;
  onBack: () => void;
  currentUserName: string;
}

const NOTE_TYPES = [
  { value: 'general',     label: 'General',    icon: '📝' },
  { value: 'clinical',    label: 'Clinical',   icon: '🏥' },
  { value: 'medication',  label: 'Medication', icon: '💊' },
  { value: 'appointment', label: 'Appointment',icon: '📅' },
  { value: 'alert',       label: 'Alert',      icon: '🚨' },
  { value: 'followup',    label: 'Follow-up',  icon: '🔄' },
];

const PRIORITIES = [
  { value: 'normal', label: 'Normal',  color: '#3B82F6' },
  { value: 'high',   label: 'High',    color: '#F59E0B' },
  { value: 'urgent', label: 'Urgent',  color: '#EF4444' },
];

function PatientNotes({ userId, onBack: _onBack, currentUserName }: PatientNotesProps) {
  const [notes, setNotes]           = useState<Note[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [saving, setSaving]         = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const textareaRef                 = useRef<HTMLTextAreaElement>(null);

  const [formData, setFormData] = useState({
    noteType: 'general',
    content: '',
    priority: 'normal',
  });

  useEffect(() => { fetchNotes(); }, [userId]);

  // Auto-focus textarea when form opens
  useEffect(() => {
    if (showAddForm) {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [showAddForm]);

  const fetchNotes = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiFetch<{ notes?: Note[] }>(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/notes/${userId}`));
      setNotes(data.notes || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notes');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.content.trim()) return;

    try {
      setSaving(true);
      setActionError(null);
      if (editingNote) {
        await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/notes/${editingNote.id}`), {
          method: 'PUT',
          body: JSON.stringify({
            noteType: formData.noteType,
            title: null,
            content: formData.content,
            tags: null,
            priority: formData.priority,
            updatedBy: currentUserName,
          }),
        });
      } else {
        await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/notes`), {
          method: 'POST',
          body: JSON.stringify({
            userId: parseInt(userId),
            noteType: formData.noteType,
            title: null,
            content: formData.content,
            tags: null,
            priority: formData.priority,
            createdBy: currentUserName,
          }),
        });
      }
      resetForm();
      fetchNotes();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save note');
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setFormData({ noteType: 'general', content: '', priority: 'normal' });
    setShowAddForm(false);
    setEditingNote(null);
  };

  const handleEdit = (note: Note) => {
    setEditingNote(note);
    setFormData({
      noteType: note.note_type,
      content: note.content,
      priority: note.priority,
    });
    setShowAddForm(true);
  };

  const handleDeleteConfirmed = async () => {
    if (confirmDeleteId === null) return;
    try {
      setActionError(null);
      await apiFetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/notes/${confirmDeleteId}`), {
        method: 'DELETE',
        body: JSON.stringify({ deletedBy: currentUserName }),
      });
      setConfirmDeleteId(null);
      fetchNotes();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete note');
      setConfirmDeleteId(null);
    }
  };

  const formatDate = (dateString: string) =>
    new Date(dateString).toLocaleString('en-IN', {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
    });

  const getNoteTypeIcon  = (t: string) => NOTE_TYPES.find(x => x.value === t)?.icon || '📝';
  const getPriorityColor = (p: string) => PRIORITIES.find(x => x.value === p)?.color || '#3B82F6';

  return (
    <div className="patient-notes-container">

      {/* ── Header ── */}
      <div className="notes-header">
        <h1>Patient Notes</h1>
        <span className="notes-count">{notes.length} notes</span>
        <button
          className={`add-note-btn${showAddForm ? ' add-note-btn--cancel' : ''}`}
          onClick={() => showAddForm ? resetForm() : setShowAddForm(true)}
        >
          {showAddForm ? '✕ Cancel' : '+ Add Note'}
        </button>
      </div>

      {/* ── Simplified Add/Edit Form ── */}
      {showAddForm && (
        <form className="note-quick-form" onSubmit={handleSubmit}>

          {/* Type chips */}
          <div className="nqf-type-row">
            {NOTE_TYPES.map(t => (
              <button
                key={t.value}
                type="button"
                className={`nqf-type-chip${formData.noteType === t.value ? ' nqf-type-chip--active' : ''}`}
                onClick={() => setFormData({ ...formData, noteType: t.value })}
              >
                <span>{t.icon}</span> {t.label}
              </button>
            ))}
          </div>

          {/* Textarea — the star of the show */}
          <textarea
            ref={textareaRef}
            className="nqf-textarea"
            value={formData.content}
            onChange={e => setFormData({ ...formData, content: e.target.value })}
            placeholder={
              formData.noteType === 'medication'  ? 'e.g. Increased Metformin to 1000mg twice daily. Monitor for GI side effects.' :
              formData.noteType === 'alert'        ? 'e.g. Patient reported fasting glucose of 320 mg/dL this morning. Advised ER visit.' :
              formData.noteType === 'followup'     ? 'e.g. Schedule follow-up in 2 weeks. Review HbA1c results before next visit.' :
              formData.noteType === 'appointment'  ? 'e.g. Consultation on Apr 20 at 10am. Bring 7-day glucose log.' :
              formData.noteType === 'clinical'     ? 'e.g. Patient presenting with fatigue and elevated fasting glucose. Diet adherence low.' :
              'Write your clinical note here...'
            }
            rows={5}
            required
            onKeyDown={e => {
              // Ctrl+Enter to save
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit(e as any);
            }}
          />

          {/* Bottom bar: priority + save */}
          <div className="nqf-bottom-bar">
            <div className="nqf-priority-row">
              <span className="nqf-priority-label">Priority:</span>
              {PRIORITIES.map(p => (
                <button
                  key={p.value}
                  type="button"
                  className={`nqf-priority-chip${formData.priority === p.value ? ' nqf-priority-chip--active' : ''}`}
                  style={formData.priority === p.value ? { background: p.color + '18', borderColor: p.color, color: p.color } : {}}
                  onClick={() => setFormData({ ...formData, priority: p.value })}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="nqf-actions">
              <span className="nqf-shortcut-hint">Ctrl+Enter to save</span>
              <button type="submit" className="nqf-save-btn" disabled={!formData.content.trim() || saving}>
                {saving ? 'Saving…' : editingNote ? 'Update Note' : 'Save Note →'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ── Inline error banner ── */}
      {actionError && (
        <div className="error-state" style={{ marginBottom: '0.75rem' }}>
          {actionError}
          <button
            style={{ marginLeft: '0.5rem', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
            onClick={() => setActionError(null)}
          >✕</button>
        </div>
      )}

      {/* ── Inline delete confirm ── */}
      {confirmDeleteId !== null && (
        <div className="error-state" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem', background: '#FEF2F2', borderColor: '#FCA5A5', color: '#991B1B' }}>
          <span>Delete this note? This cannot be undone.</span>
          <button className="btn-delete" onClick={handleDeleteConfirmed}>Yes, delete</button>
          <button className="btn-edit" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
        </div>
      )}

      {/* ── Notes List ── */}
      <div className="notes-list">
        {loading && (
          <div className="loading-state">
            <div className="spinner" />
            <p>Loading notes…</p>
          </div>
        )}
        {error && <div className="error-state">{error}</div>}

        {!loading && !error && notes.length === 0 && (
          <div className="empty-state">
            <div className="empty-icon">📝</div>
            <h3>No notes yet</h3>
            <p>Click <strong>+ Add Note</strong> to log your first clinical observation</p>
          </div>
        )}

        {!loading && !error && notes.map(note => (
          <div key={note.id} className="note-card">
            <div className="note-card-header">
              <div className="note-type-badge">
                <span className="note-icon">{getNoteTypeIcon(note.note_type)}</span>
                <span className="note-type-label">{note.note_type}</span>
              </div>
              <div
                className="note-priority-badge"
                style={{ background: getPriorityColor(note.priority) + '18', color: getPriorityColor(note.priority), border: `1px solid ${getPriorityColor(note.priority)}40` }}
              >
                {note.priority}
              </div>
            </div>

            <p className="note-content">{note.content}</p>

            <div className="note-footer">
              <div className="note-meta">
                {formatDate(note.created_at)} · {note.created_by}
                {note.updated_at && <span> · edited</span>}
              </div>
              <div className="note-actions">
                <button className="btn-edit"   onClick={() => handleEdit(note)}>Edit</button>
                <button className="btn-delete" onClick={() => setConfirmDeleteId(note.id)}>Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default PatientNotes;
