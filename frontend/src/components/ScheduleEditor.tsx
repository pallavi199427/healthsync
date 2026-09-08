import { useState, useEffect, useCallback } from 'react';
import { DashboardConfig, WeeklySchedule, DaySchedule, TimeSlot, LeaveEntry } from '../types';
import {
  getWeekPattern,
  setWeekPattern,
  markLeave,
  deleteLeave,
  getLeaves,
  applyWeekPatternToDays,
} from '../services/availabilityService';
import { ApiCallError } from '../services/apiClient';
import './ScheduleEditor.css';

interface ScheduleEditorProps {
  config: DashboardConfig;
  onCancel: () => void;
}

const DAYS: DaySchedule['day'][] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_FULL: Record<string, string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday',
  Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
};

function uid(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function buildDefaultSchedule(userId: string): WeeklySchedule {
  return {
    userId,
    updatedAt: new Date().toISOString(),
    days: DAYS.map(day => ({
      day,
      enabled: !['Sat', 'Sun'].includes(day),
      slots: !['Sat', 'Sun'].includes(day)
        ? [{ id: uid(), start: '09:00', end: '17:00' }]
        : [],
    })),
    leaves: [],
  };
}

function ScheduleEditor({ config, onCancel }: ScheduleEditorProps) {
  const [schedule, setSchedule] = useState<WeeklySchedule>(
    () => buildDefaultSchedule(config.userId)
  );
  const [loading, setLoading] = useState(true);
  const [leaveFrom, setLeaveFrom] = useState('');
  const [leaveTo, setLeaveTo] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveErr, setLeaveErr] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [copyFlash, setCopyFlash] = useState<number | null>(null);

  // Load saved week pattern and upcoming leaves on mount
  const loadFromApi = useCallback(async () => {
    try {
      const today = new Date();
      const in90Days = new Date(today);
      in90Days.setDate(today.getDate() + 90);
      const fmt = (d: Date) => d.toISOString().slice(0, 10);

      const [pattern, leaves] = await Promise.all([
        getWeekPattern(config.userId, config.authToken),
        getLeaves(config.userId, config.authToken, fmt(today), fmt(in90Days)),
      ]);

      setSchedule(prev => ({
        ...prev,
        days: pattern ? applyWeekPatternToDays(prev.days, pattern) : prev.days,
        leaves,
      }));
    } catch {
      // Non-blocking — fall back to defaults silently
    } finally {
      setLoading(false);
    }
  }, [config.userId, config.authToken]);

  useEffect(() => { loadFromApi(); }, [loadFromApi]);

  const toggleDay = (dayIdx: number) => {
    setSchedule(prev => ({
      ...prev,
      days: prev.days.map((d, i) => {
        if (i !== dayIdx) return d;
        const enabled = !d.enabled;
        return {
          ...d,
          enabled,
          slots: enabled && d.slots.length === 0
            ? [{ id: uid(), start: '09:00', end: '17:00' }]
            : d.slots,
        };
      }),
    }));
  };

  const addSlot = (dayIdx: number) => {
    setSchedule(prev => ({
      ...prev,
      days: prev.days.map((d, i) => {
        if (i !== dayIdx) return d;
        const lastEnd = d.slots[d.slots.length - 1]?.end ?? '09:00';
        const newSlot: TimeSlot = { id: uid(), start: lastEnd, end: lastEnd };
        return { ...d, slots: [...d.slots, newSlot] };
      }),
    }));
  };

  const removeSlot = (dayIdx: number, slotId: string) => {
    setSchedule(prev => ({
      ...prev,
      days: prev.days.map((d, i) => {
        if (i !== dayIdx) return d;
        return { ...d, slots: d.slots.filter(s => s.id !== slotId) };
      }),
    }));
  };

  const updateSlot = (dayIdx: number, slotId: string, field: 'start' | 'end', value: string) => {
    setSchedule(prev => ({
      ...prev,
      days: prev.days.map((d, i) => {
        if (i !== dayIdx) return d;
        return {
          ...d,
          slots: d.slots.map(s => s.id === slotId ? { ...s, [field]: value } : s),
        };
      }),
    }));
  };

  // Copies slots only to OTHER enabled days — does not force-enable disabled days
  const copyToAll = (dayIdx: number) => {
    const sourceSlots = schedule.days[dayIdx].slots;
    setSchedule(prev => ({
      ...prev,
      days: prev.days.map((d, i) => {
        if (i === dayIdx || !d.enabled) return d;
        return { ...d, slots: sourceSlots.map(s => ({ ...s, id: uid() })) };
      }),
    }));
    setCopyFlash(dayIdx);
    setTimeout(() => setCopyFlash(null), 1200);
  };

  const addLeave = async () => {
    if (!leaveFrom || !leaveTo) { setLeaveErr('Both dates are required.'); return; }
    if (leaveFrom > leaveTo) { setLeaveErr('"From" date must be on or before "To" date.'); return; }
    setLeaveErr(null);
    const entry: LeaveEntry = {
      id: uid(), from: leaveFrom, to: leaveTo,
      reason: leaveReason.trim() || undefined,
    };
    try {
      await markLeave(config.userId, config.authToken, entry);
      setSchedule(prev => ({ ...prev, leaves: [...prev.leaves, entry] }));
      setLeaveFrom(''); setLeaveTo(''); setLeaveReason('');
    } catch (err) {
      const msg = err instanceof ApiCallError ? err.apiError.message : 'Failed to save absence.';
      setLeaveErr(msg);
    }
  };

  const removeLeave = async (id: string) => {
    const entry = schedule.leaves.find(l => l.id === id);
    if (!entry) return;
    try {
      await deleteLeave(config.userId, config.authToken, entry);
      setSchedule(prev => ({ ...prev, leaves: prev.leaves.filter(l => l.id !== id) }));
    } catch (err) {
      const msg = err instanceof ApiCallError ? err.apiError.message : 'Failed to remove absence.';
      setLeaveErr(msg);
    }
  };

  const handleSave = async () => {
    try {
      await setWeekPattern(config.userId, config.authToken, schedule.days);
      setSchedule(prev => ({ ...prev, updatedAt: new Date().toISOString() }));
      setSaveMsg({ text: 'Schedule saved successfully.', ok: true });
    } catch (err) {
      const msg = err instanceof ApiCallError ? err.apiError.message : 'Failed to save schedule.';
      setSaveMsg({ text: msg, ok: false });
    } finally {
      setTimeout(() => setSaveMsg(null), 3000);
    }
  };

  const formatLeaveDate = (d: string) => {
    try {
      return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', {
        day: 'numeric', month: 'short', year: 'numeric'
      });
    } catch { return d; }
  };

  if (loading) {
    return <div className="se-root se-loading">Loading schedule…</div>;
  }

  return (
    <div className="se-root">

      {/* ── Weekly Availability ── */}
      <div className="se-section-title">Weekly Availability</div>
      <div className="se-grid">
        {schedule.days.map((day, dayIdx) => (
          <div
            key={day.day}
            className={`se-card${!day.enabled ? ' se-card--off' : ''}${copyFlash === dayIdx ? ' se-card--flash' : ''}`}
          >
            {/* Card header */}
            <div className="se-card-header">
              <span className="se-day-name">{DAY_FULL[day.day]}</span>
              <div className="se-card-controls">
                {day.enabled && day.slots.length > 0 && (
                  <button
                    type="button"
                    className="se-copy-btn"
                    title="Copy these hours to all other active days"
                    onClick={() => copyToAll(dayIdx)}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                    </svg>
                    Copy to all
                  </button>
                )}
                <label className="se-toggle" title={day.enabled ? 'Disable' : 'Enable'}>
                  <input type="checkbox" checked={day.enabled} onChange={() => toggleDay(dayIdx)} />
                  <span className="se-toggle-track">
                    <span className="se-toggle-thumb" />
                  </span>
                </label>
              </div>
            </div>

            {/* Card body */}
            <div className="se-card-body">
              {!day.enabled ? (
                <p className="se-unavailable">Not available</p>
              ) : (
                <>
                  {day.slots.map((slot, slotIdx) => (
                    <div key={slot.id} className="se-slot">
                      <input
                        type="time"
                        className="se-time"
                        value={slot.start}
                        onChange={e => updateSlot(dayIdx, slot.id, 'start', e.target.value)}
                      />
                      <span className="se-slot-dash">–</span>
                      <input
                        type="time"
                        className="se-time"
                        value={slot.end}
                        onChange={e => updateSlot(dayIdx, slot.id, 'end', e.target.value)}
                      />
                      {day.slots.length > 1 && (
                        <button
                          type="button"
                          className="se-remove"
                          aria-label="Remove slot"
                          onClick={() => removeSlot(dayIdx, slot.id)}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                          </svg>
                        </button>
                      )}
                      {/* spacer so single-slot rows align the same width */}
                      {day.slots.length === 1 && slotIdx === 0 && (
                        <span className="se-remove-spacer" />
                      )}
                    </div>
                  ))}
                  <button type="button" className="se-add-slot" onClick={() => addSlot(dayIdx)}>
                    + Add slot
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ── Leave / Unavailability ── */}
      <div className="se-section-title se-section-title--gap">Leave &amp; Unavailability</div>
      <div className="se-leave-form">
        <div className="se-leave-fields">
          <div className="se-field">
            <label className="se-label">From</label>
            <input type="date" className="se-input" value={leaveFrom} onChange={e => setLeaveFrom(e.target.value)} />
          </div>
          <div className="se-field">
            <label className="se-label">To</label>
            <input type="date" className="se-input" value={leaveTo} onChange={e => setLeaveTo(e.target.value)} />
          </div>
          <div className="se-field se-field--reason">
            <label className="se-label">Reason <span className="se-optional">(optional)</span></label>
            <input
              type="text"
              className="se-input"
              placeholder="e.g. Medical Conference, Personal Leave"
              value={leaveReason}
              onChange={e => setLeaveReason(e.target.value)}
            />
          </div>
          <button type="button" className="se-add-leave-btn" onClick={addLeave}>
            Mark Absence
          </button>
        </div>
        {leaveErr && <p className="se-err">{leaveErr}</p>}
      </div>

      {schedule.leaves.length > 0 && (
        <ul className="se-leave-list">
          {schedule.leaves.map(entry => (
            <li key={entry.id} className="se-leave-item">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="se-leave-ico">
                <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
              <span className="se-leave-dates">{formatLeaveDate(entry.from)} → {formatLeaveDate(entry.to)}</span>
              {entry.reason && <span className="se-leave-reason">{entry.reason}</span>}
              <button type="button" className="se-remove" aria-label="Remove" onClick={() => removeLeave(entry.id)}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* ── Footer ── */}
      <div className="se-footer">
        {saveMsg && (
          <span className={`se-save-msg${saveMsg.ok ? ' se-save-msg--ok' : ' se-save-msg--err'}`}>
            {saveMsg.text}
          </span>
        )}
        <div className="se-footer-actions">
          <button type="button" className="se-btn se-btn--ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="se-btn se-btn--primary" onClick={handleSave}>Save Schedule</button>
        </div>
      </div>

    </div>
  );
}

export default ScheduleEditor;
