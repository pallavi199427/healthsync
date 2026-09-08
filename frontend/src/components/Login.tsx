import { useState } from 'react';
import { DashboardConfig } from '../types';
import { loginStaff } from '../services/staffAuthService';
import './Login.css';

interface LoginProps {
  onLogin: (config: DashboardConfig, rememberMe: boolean) => void;
  onShowSignup: () => void;
}

function Login({ onLogin, onShowSignup }: LoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const config = await loginStaff(email, password);
      onLogin(config, rememberMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const formatError = (errString: string) => {
    switch (errString) {
      case 'invalid_credentials':
        return 'The email address or password you entered is incorrect. Please try again.';
      case 'email_not_verified':
        return 'Please verify your email address before signing in — check your inbox for the verification link.';
      case 'account_inactive':
        return 'Your account has been created and verified, and is awaiting approval by a program admin.';
      default:
        return errString.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    }
  };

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

          <div className="login-stat-cards">
            <div className="login-stat-card">
              <div className="stat-icon stat-icon-blue">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                </svg>
              </div>
              <div className="stat-info">
                <span className="stat-value">Active Patients</span>
                <span className="stat-label">Real-time monitoring</span>
              </div>
            </div>

            <div className="login-stat-card">
              <div className="stat-icon stat-icon-teal">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                </svg>
              </div>
              <div className="stat-info">
                <span className="stat-value">CGM Analytics</span>
                <span className="stat-label">Continuous glucose data</span>
              </div>
            </div>

            <div className="login-stat-card">
              <div className="stat-icon stat-icon-green">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                </svg>
              </div>
              <div className="stat-info">
                <span className="stat-value">Care Protocols</span>
                <span className="stat-label">Personalised treatment plans</span>
              </div>
            </div>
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
            <h1>Sign in</h1>
            <p>Access the clinical dashboard</p>
          </div>

          <form onSubmit={handleSubmit} className="login-form">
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
                  placeholder="doctor@revival.com"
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
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M3.33334 10C3.33334 10 5.83334 5 10 5C14.1667 5 16.6667 10 16.6667 10C16.6667 10 14.1667 15 10 15C5.83334 15 3.33334 10 3.33334 10Z" stroke="#94A3B8" strokeWidth="1.5"/>
                      <circle cx="10" cy="10" r="2.5" stroke="#94A3B8" strokeWidth="1.5"/>
                      <line x1="3" y1="3" x2="17" y2="17" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M3.33334 10C3.33334 10 5.83334 5 10 5C14.1667 5 16.6667 10 16.6667 10C16.6667 10 14.1667 15 10 15C5.83334 15 3.33334 10 3.33334 10Z" stroke="#94A3B8" strokeWidth="1.5"/>
                      <circle cx="10" cy="10" r="2.5" stroke="#94A3B8" strokeWidth="1.5"/>
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <div className="form-options">
              <label className="checkbox-label">
                <input type="checkbox" className="checkbox-input" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                <span className="checkbox-text">Keep me signed in</span>
              </label>
              <a href="#" className="forgot-password-link">Forgot password?</a>
            </div>

            {error && (
              <div className="error-alert" role="alert">
                <div className="error-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                  </svg>
                </div>
                <div className="error-text">{formatError(error)}</div>
              </div>
            )}

            <button type="submit" className="login-button" disabled={loading}>
              {loading ? 'Signing in…' : 'Sign In to Dashboard'}
            </button>
          </form>

          <div className="login-form-footer">
            <p>Need access? <a href="#" onClick={(e) => { e.preventDefault(); onShowSignup(); }}>Create an account</a></p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Login;
