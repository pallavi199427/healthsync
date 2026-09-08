import { useState } from 'react';
import type { ReactElement } from 'react';
import { DashboardConfig } from '../types';
import ScheduleEditor from './ScheduleEditor';
import './SettingsView.css';

interface SettingsViewProps {
  config: DashboardConfig;
}

type SettingsPage = 'profile' | 'security' | 'schedule';

const NAV_ITEMS: { id: SettingsPage; label: string; icon: ReactElement }[] = [
  {
    id: 'profile',
    label: 'Profile',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
        <circle cx="12" cy="7" r="4"/>
      </svg>
    ),
  },
  {
    id: 'security',
    label: 'Security',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      </svg>
    ),
  },
  {
    id: 'schedule',
    label: 'Schedule',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
        <line x1="16" y1="2" x2="16" y2="6"/>
        <line x1="8" y1="2" x2="8" y2="6"/>
        <line x1="3" y1="10" x2="21" y2="10"/>
      </svg>
    ),
  },
];

export function getRoleBadgeClass(role: string): string {
  if (role.includes('doctor'))         return 'sv-role-badge sv-role-doctor';
  if (role.includes('program_admin'))  return 'sv-role-badge sv-role-super';
  if (role.includes('technical_admin')) return 'sv-role-badge sv-role-technical';
  if (role.includes('dha'))            return 'sv-role-badge sv-role-dha';
  return 'sv-role-badge sv-role-default';
}

function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 8)              score++;
  if (/[A-Z]/.test(pw))           score++;
  if (/[0-9]/.test(pw))           score++;
  if (/[^A-Za-z0-9]/.test(pw))   score++;
  const map = [
    { label: '',          color: 'transparent' },
    { label: 'Weak',      color: '#EF4444' },
    { label: 'Fair',      color: '#F59E0B' },
    { label: 'Strong',    color: '#3B82F6' },
    { label: 'Very Strong', color: '#10B981' },
  ];
  return { score, ...map[score] };
}

function SettingsView({ config }: SettingsViewProps) {
  const [page, setPage] = useState<SettingsPage>('profile');
  const [editingSchedule, setEditingSchedule] = useState(false);

  // Security state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword]         = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent]         = useState(false);
  const [showNew, setShowNew]                 = useState(false);
  const [showConfirm, setShowConfirm]         = useState(false);
  const [pwMsg, setPwMsg]                     = useState<{ text: string; ok: boolean } | null>(null);

  const strength = getPasswordStrength(newPassword);
  const requirements = [
    { label: '8+ characters',      met: newPassword.length >= 8 },
    { label: 'Uppercase letter',   met: /[A-Z]/.test(newPassword) },
    { label: 'Number',             met: /[0-9]/.test(newPassword) },
    { label: 'Special character',  met: /[^A-Za-z0-9]/.test(newPassword) },
  ];

  const handlePageChange = (p: SettingsPage) => {
    setPage(p);
    if (p !== 'schedule') setEditingSchedule(false);
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwMsg({ text: 'Please fill in all password fields.', ok: false });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ text: 'New passwords do not match.', ok: false });
      return;
    }
    if (newPassword.length < 8) {
      setPwMsg({ text: 'Password must be at least 8 characters.', ok: false });
      return;
    }
    setPwMsg({ text: 'Password updated successfully.', ok: true });
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setTimeout(() => setPwMsg(null), 4000);
  };

  const EyeIcon = ({ open }: { open: boolean }) =>
    open ? (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
        <line x1="1" y1="1" x2="23" y2="23"/>
      </svg>
    ) : (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    );

  const CheckIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  );

  return (
    <div className="sv-root">
      {/* ── Left sidenav ── */}
      <aside className="sv-sidenav">
        <div className="sv-sidenav-header">
          <div className="sv-sidenav-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </div>
          <h2 className="sv-title">Settings</h2>
        </div>

        <nav className="sv-nav">
          {NAV_ITEMS.map(item => (
            <button
              key={item.id}
              type="button"
              className={`sv-nav-item${page === item.id ? ' sv-nav-active' : ''}`}
              onClick={() => handlePageChange(item.id)}
            >
              <span className="sv-nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sv-sidenav-footer">
          <div className="sv-session-info">
            <span className="sv-session-dot" />
            <span className="sv-session-text">Active session</span>
          </div>
        </div>
      </aside>

      {/* ── Right content ── */}
      <div className="sv-content">

        {/* ── Profile ── */}
        {page === 'profile' && (
          <div className="sv-section">
            <div className="sv-section-header">
              <h3>Profile</h3>
              <p>Your identity, credentials, and account details</p>
            </div>

            {/* Identity hero */}
            <div className="sv-card sv-profile-hero">
              <div className="sv-avatar-wrap">
                <div className="sv-avatar-lg">
                  {config.userName ? config.userName.slice(0, 2).toUpperCase() : config.userId.slice(0, 2).toUpperCase()}
                </div>
                <div className="sv-avatar-status" />
              </div>
              <div className="sv-profile-identity">
                <div className="sv-profile-name">{config.userName}</div>
                <div className="sv-profile-meta">
                  <span className={getRoleBadgeClass(config.role)}>
                    {config.role.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>
            </div>

            {/* Info fields */}
            <div className="sv-card">
              <div className="sv-card-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                Account Information
              </div>
              <div className="sv-fields">
                {[
                  { label: 'User ID',      value: config.userId },
                  { label: 'Full Name',    value: config.userName },
                  { label: 'Email',        value: config.userEmail },
                  { label: 'Role',         value: config.role.replace(/_/g, ' ') },
                  { label: 'Environment', value: 'Development' },
                ].map(f => (
                  <div key={f.label} className="sv-field">
                    <span className="sv-field-label">{f.label}</span>
                    <span className="sv-field-value">{f.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Session info */}
            <div className="sv-card sv-session-card">
              <div className="sv-card-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
                </svg>
                Current Session
              </div>
              <div className="sv-session-row">
                <div className="sv-session-item">
                  <span className="sv-session-label">STATUS</span>
                  <span className="sv-session-val sv-session-active">
                    <span className="sv-dot-green" /> Active
                  </span>
                </div>
                <div className="sv-session-item">
                  <span className="sv-session-label">DEVICE</span>
                  <span className="sv-session-val">Web Browser</span>
                </div>
                <div className="sv-session-item">
                  <span className="sv-session-label">SIGNED IN</span>
                  <span className="sv-session-val">{new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Security ── */}
        {page === 'security' && (
          <div className="sv-section">
            <div className="sv-section-header">
              <h3>Security</h3>
              <p>Update your password and review active sessions</p>
            </div>

            {/* Change password */}
            <div className="sv-card">
              <div className="sv-card-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
                Change Password
              </div>
              <form onSubmit={handleChangePassword} className="sv-form">

                <div className="sv-form-field">
                  <label className="sv-label">Current Password</label>
                  <div className="sv-input-wrap">
                    <input
                      type={showCurrent ? 'text' : 'password'}
                      className="sv-input"
                      placeholder="Enter current password"
                      value={currentPassword}
                      onChange={e => setCurrentPassword(e.target.value)}
                      autoComplete="current-password"
                    />
                    <button type="button" className="sv-eye-btn" onClick={() => setShowCurrent(v => !v)} tabIndex={-1}>
                      <EyeIcon open={showCurrent} />
                    </button>
                  </div>
                </div>

                <div className="sv-pw-row">
                  <div className="sv-form-field">
                    <label className="sv-label">New Password</label>
                    <div className="sv-input-wrap">
                      <input
                        type={showNew ? 'text' : 'password'}
                        className="sv-input"
                        placeholder="Create a strong password"
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <button type="button" className="sv-eye-btn" onClick={() => setShowNew(v => !v)} tabIndex={-1}>
                        <EyeIcon open={showNew} />
                      </button>
                    </div>
                  </div>
                  <div className="sv-form-field">
                    <label className="sv-label">Confirm New Password</label>
                    <div className="sv-input-wrap">
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        className="sv-input"
                        placeholder="Repeat new password"
                        value={confirmPassword}
                        onChange={e => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <button type="button" className="sv-eye-btn" onClick={() => setShowConfirm(v => !v)} tabIndex={-1}>
                        <EyeIcon open={showConfirm} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline feedback row — strength + match side by side */}
                {(newPassword.length > 0 || confirmPassword.length > 0) && (
                  <div className="sv-pw-feedback">
                    {newPassword.length > 0 && (
                      <div className="sv-strength-wrap">
                        <div className="sv-strength-bar">
                          {[1,2,3,4].map(i => (
                            <div key={i} className="sv-strength-seg"
                              style={{ background: i <= strength.score ? strength.color : '#E2E8F0' }} />
                          ))}
                        </div>
                        <span className="sv-strength-label" style={{ color: strength.color }}>
                          {strength.label}
                        </span>
                      </div>
                    )}
                    {confirmPassword.length > 0 && (
                      <span className={newPassword === confirmPassword ? 'sv-match' : 'sv-mismatch'}>
                        {newPassword === confirmPassword ? '✓ Passwords match' : 'Passwords do not match'}
                      </span>
                    )}
                  </div>
                )}

                {/* Requirements — only shown while typing */}
                {newPassword.length > 0 && (
                  <div className="sv-requirements">
                    {requirements.map(r => (
                      <div key={r.label} className={`sv-req ${r.met ? 'sv-req-met' : 'sv-req-unmet'}`}>
                        <span className="sv-req-icon">
                          {r.met ? <CheckIcon /> : <span style={{ fontSize: 10 }}>○</span>}
                        </span>
                        {r.label}
                      </div>
                    ))}
                  </div>
                )}

                {pwMsg && (
                  <div className={`sv-msg${pwMsg.ok ? ' sv-msg-ok' : ' sv-msg-err'}`}>{pwMsg.text}</div>
                )}

                <div className="sv-form-footer">
                  <button
                    type="submit"
                    className="sv-btn sv-btn-primary"
                    disabled={!currentPassword || strength.score < 2 || newPassword !== confirmPassword || !confirmPassword}
                  >
                    Update Password
                  </button>
                  <span className="sv-form-hint">Must be at least 8 characters with a number and uppercase letter</span>
                </div>

              </form>
            </div>

            {/* Active sessions */}
            <div className="sv-card">
              <div className="sv-card-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
                </svg>
                Active Sessions
              </div>
              <div className="sv-sessions-table">
                <div className="sv-sessions-row sv-sessions-head">
                  <span>Device</span>
                  <span>Last Active</span>
                  <span>Status</span>
                </div>
                <div className="sv-sessions-row">
                  <span className="sv-session-device">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
                    </svg>
                    Web Browser
                    <span className="sv-this-device">This device</span>
                  </span>
                  <span className="sv-session-time">Just now</span>
                  <span className="sv-session-badge-active">Active</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Schedule ── */}
        {page === 'schedule' && (
          <div className="sv-section sv-section--wide">
            <div className="sv-section-header">
              <h3>Schedule</h3>
              <p>Set your availability and consultation time slots</p>
            </div>
            <div className={`sv-card${editingSchedule ? ' sv-card--schedule-edit' : ''}`}>
              <div className="sv-card-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
                Consultation Availability
              </div>
              {!editingSchedule ? (
                <div className="sv-schedule-placeholder">
                  <div className="sv-schedule-placeholder-icon">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                      <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                      <line x1="12" y1="14" x2="12" y2="18"/><line x1="10" y1="16" x2="14" y2="16"/>
                    </svg>
                  </div>
                  <p className="sv-schedule-placeholder-text">
                    Configure your working hours and appointment slots so patients and coordinators can book consultations with you.
                  </p>
                  <button type="button" className="sv-btn sv-btn-primary" onClick={() => setEditingSchedule(true)}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                      <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    Set Schedule
                  </button>
                </div>
              ) : (
                <ScheduleEditor config={config} onCancel={() => setEditingSchedule(false)} />
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default SettingsView;
