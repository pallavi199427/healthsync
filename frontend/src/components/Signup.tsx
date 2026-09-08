import { useState } from 'react';
import { signupStaff, SignupResponse } from '../services/staffAuthService';
import { ApiCallError } from '../services/apiClient';
import './Login.css';

// Matches the backend's SelfSignupRole — program_admin/technical_admin/
// health_coach can't self-register; a program admin promotes via the Team
// page's role dropdown if one of those is ever needed.
type Role = 'doctor' | 'dha_admin';

const ROLE_LABELS: Record<Role, string> = {
  doctor: 'Doctor',
  dha_admin: 'DHA Admin',
};

interface SignupProps {
  onBackToLogin: () => void;
}

function Signup({ onBackToLogin }: SignupProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('doctor');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState<SignupResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await signupStaff(email, password, fullName, role);
      setSubmitted(result);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="login-container">
        <div className="login-left">
          <div className="login-left-inner">
            <div className="login-brand">
              <div className="login-logo-mark">
                <svg width="36" height="36" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect width="36" height="36" rx="8" fill="#0EA5E9"/>
                  <path d="M6 18h5l3-7 4 14 3-10 2 3h7" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <span className="login-brand-name">Revival365</span>
            </div>
            <div className="login-left-tagline">
              <h2>Clinical Intelligence<br/>Dashboard</h2>
              <p>Precision health monitoring for diabetes care teams</p>
            </div>
            <div className="login-left-footer">
              <span>© 2025 Revival365 AI Pvt Ltd.</span>
            </div>
          </div>
        </div>
        <div className="login-right">
          <div className="login-form-wrapper">
            <div className="login-form-header">
              <h1>Account created</h1>
              <p>{submitted.message}</p>
            </div>
            <div className="login-form-footer">
              <p><a href="#" onClick={(e) => { e.preventDefault(); onBackToLogin(); }}>Back to sign in</a></p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="login-container">
      {/* Left Panel */}
      <div className="login-left">
        <div className="login-left-inner">
          <div className="login-brand">
            <div className="login-logo-mark">
              <svg width="36" height="36" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect width="36" height="36" rx="8" fill="#0EA5E9"/>
                <path d="M6 18h5l3-7 4 14 3-10 2 3h7" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <span className="login-brand-name">Revival365</span>
          </div>
          <div className="login-left-tagline">
            <h2>Clinical Intelligence<br/>Dashboard</h2>
            <p>Precision health monitoring for diabetes care teams</p>
          </div>
          <div className="login-left-footer">
            <span>© 2025 Revival365 AI Pvt Ltd.</span>
          </div>
        </div>
      </div>

      {/* Right Panel */}
      <div className="login-right">
        <div className="login-form-wrapper">
          <div className="login-form-header">
            <h1>Create account</h1>
            <p>Register for clinical dashboard access</p>
          </div>

          <form onSubmit={handleSubmit} className="login-form">
            <div className="form-group">
              <label htmlFor="fullName" className="form-label">Full Name</label>
              <div className="input-wrapper">
                <div className="input-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
                  </svg>
                </div>
                <input
                  id="fullName"
                  type="text"
                  className="form-input"
                  placeholder="Dr. First Last"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="email" className="form-label">Email Address</label>
              <div className="input-wrapper">
                <div className="input-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                    <polyline points="22,6 12,13 2,6"/>
                  </svg>
                </div>
                <input
                  id="email"
                  type="email"
                  className="form-input"
                  placeholder="name@organisation.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="password" className="form-label">Password</label>
              <div className="input-wrapper">
                <div className="input-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                  </svg>
                </div>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input form-input-password"
                  placeholder="Min. 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
                      <path d="M3.33334 10C3.33334 10 5.83334 5 10 5C14.1667 5 16.6667 10 16.6667 10C16.6667 10 14.1667 15 10 15C5.83334 15 3.33334 10 3.33334 10Z" stroke="#94A3B8" strokeWidth="1.5"/>
                      <circle cx="10" cy="10" r="2.5" stroke="#94A3B8" strokeWidth="1.5"/>
                      <line x1="3" y1="3" x2="17" y2="17" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
                      <path d="M3.33334 10C3.33334 10 5.83334 5 10 5C14.1667 5 16.6667 10 16.6667 10C16.6667 10 14.1667 15 10 15C5.83334 15 3.33334 10 3.33334 10Z" stroke="#94A3B8" strokeWidth="1.5"/>
                      <circle cx="10" cy="10" r="2.5" stroke="#94A3B8" strokeWidth="1.5"/>
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="role" className="form-label">Role</label>
              <div className="input-wrapper">
                <div className="input-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  </svg>
                </div>
                <select
                  id="role"
                  className="form-input"
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  style={{ appearance: 'none', cursor: 'pointer' }}
                >
                  {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </div>
            </div>

            {error && (
              <p style={{ color: '#DC2626', fontSize: '0.875rem', margin: '0 0 4px' }}>{error}</p>
            )}

            <button type="submit" className="login-button" disabled={loading}>
              {loading ? 'Creating account…' : 'Create Account'}
            </button>
          </form>

          <div className="login-form-footer">
            <p>Already have an account? <a href="#" onClick={(e) => { e.preventDefault(); onBackToLogin(); }}>Sign in</a></p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Signup;
