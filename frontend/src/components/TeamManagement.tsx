import { useEffect, useState } from 'react';
import { getRoleBadgeClass } from './SettingsView';
import {
  listStaff,
  listPendingStaff,
  setStaffActive,
  setStaffRole,
  resetStaffPassword,
  StaffItem,
  StaffRole,
} from '../services/staffAdminService';
import { ApiCallError } from '../services/apiClient';
import './TeamManagement.css';

const ROLE_OPTIONS: { value: StaffRole; label: string }[] = [
  { value: 'doctor', label: 'Doctor' },
  { value: 'health_coach', label: 'Health Coach' },
  { value: 'dha_admin', label: 'DHA Admin' },
  { value: 'program_admin', label: 'Program Admin' },
  { value: 'technical_admin', label: 'Technical Admin' },
];

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

interface TeamManagementProps {
  onStaffApproved?: () => void;
}

function TeamManagement({ onStaffApproved }: TeamManagementProps) {
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [pending, setPending] = useState<StaffItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [resetResult, setResetResult] = useState<{ staffId: number; email: string; password: string } | null>(null);

  useEffect(() => {
    void loadStaff();
  }, []);

  async function loadStaff() {
    setLoading(true);
    setError(null);
    try {
      const [staffData, pendingData] = await Promise.all([listStaff(), listPendingStaff()]);
      setStaff(staffData);
      setPending(pendingData);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load staff');
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleActive(item: StaffItem) {
    setBusyId(item.id);
    setError(null);
    try {
      const updated = await setStaffActive(item.id, !item.is_active);
      setStaff(prev => prev.map(s => (s.id === updated.id ? updated : s)));
      const wasPending = pending.some(s => s.id === updated.id);
      setPending(prev => prev.filter(s => s.id !== updated.id));
      if (wasPending && updated.is_active) {
        onStaffApproved?.();
      }
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to update status');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRoleChange(item: StaffItem, role: StaffRole) {
    if (role === item.role) return;
    setBusyId(item.id);
    setError(null);
    try {
      const updated = await setStaffRole(item.id, role);
      setStaff(prev => prev.map(s => (s.id === updated.id ? updated : s)));
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to update role');
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetPassword(item: StaffItem) {
    setBusyId(item.id);
    setError(null);
    try {
      const result = await resetStaffPassword(item.id);
      setResetResult({ staffId: item.id, email: item.email, password: result.temporary_password });
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to reset password');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="tm-shell">
      <header className="tm-header">
        <div>
          <h1 className="ps-page-title">Team</h1>
          <p className="tm-subtitle">Manage staff accounts, roles, and access</p>
        </div>
      </header>

      {error && <div className="tm-error">{error}</div>}

      {pending.length > 0 && (
        <div className="tm-pending-banner">
          <strong>{pending.length} account{pending.length === 1 ? '' : 's'} awaiting approval</strong>
          <span className="tm-pending-names">
            {pending.map(p => p.full_name || p.email).join(', ')}
          </span>
        </div>
      )}

      {resetResult && (
        <div className="tm-reset-banner">
          <div>
            <strong>Password reset for {resetResult.email}</strong>
            <div className="tm-reset-password">{resetResult.password}</div>
            <p className="tm-reset-note">
              Share this temporary password with the staff member directly. It will not be shown again.
            </p>
          </div>
          <button type="button" className="tm-dismiss" onClick={() => setResetResult(null)}>Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="tm-loading">Loading staff…</div>
      ) : (
        <div className="tm-table-wrap">
          <table className="tm-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Joined</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {staff.map(item => (
                <tr key={item.id} className={item.is_active ? '' : 'tm-row-inactive'}>
                  <td>{item.full_name || '—'}</td>
                  <td>{item.email}</td>
                  <td>
                    <select
                      className="tm-role-select"
                      value={item.role}
                      disabled={busyId === item.id}
                      onChange={e => void handleRoleChange(item, e.target.value as StaffRole)}
                    >
                      {ROLE_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                    <span className={getRoleBadgeClass(item.role)} style={{ marginLeft: 8 }}>
                      {item.role.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`tm-status-toggle ${item.is_active ? 'tm-status-active' : 'tm-status-inactive'}`}
                      disabled={busyId === item.id}
                      onClick={() => void handleToggleActive(item)}
                      title={item.is_active ? 'Click to deactivate this account' : 'Click to reactivate this account'}
                    >
                      {item.is_active ? '● Active' : '○ Inactive'}
                    </button>
                  </td>
                  <td>{formatDate(item.created_at)}</td>
                  <td>
                    <button
                      type="button"
                      className="tm-reset-btn"
                      disabled={busyId === item.id}
                      onClick={() => void handleResetPassword(item)}
                    >
                      Reset Password
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default TeamManagement;
