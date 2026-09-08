import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { verifyStaffEmail, resendStaffVerification } from '../services/staffAuthService';
import { ApiCallError } from '../services/apiClient';
import './Login.css';

type Status = 'verifying' | 'success' | 'failure';

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [status, setStatus] = useState<Status>('verifying');
  const [message, setMessage] = useState('');
  const [resendEmail, setResendEmail] = useState('');
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus('failure');
      setMessage('No verification token was provided.');
      return;
    }
    verifyStaffEmail(token)
      .then(result => {
        setStatus('success');
        setMessage(result.message);
      })
      .catch(err => {
        setStatus('failure');
        setMessage(
          err instanceof ApiCallError
            ? 'This verification link is invalid or has expired.'
            : 'Something went wrong verifying your email.',
        );
      });
  }, [token]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResending(true);
    setResendStatus(null);
    try {
      const result = await resendStaffVerification(resendEmail);
      setResendStatus(result.message);
    } catch {
      setResendStatus('Something went wrong. Please try again shortly.');
    } finally {
      setResending(false);
    }
  };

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
          {status === 'verifying' && (
            <div className="login-form-header">
              <h1>Verifying your email…</h1>
            </div>
          )}

          {status === 'success' && (
            <>
              <div className="login-form-header">
                <h1>Email verified</h1>
                <p>{message}</p>
              </div>
              <div className="login-form-footer">
                <p><a href="/">Back to sign in</a></p>
              </div>
            </>
          )}

          {status === 'failure' && (
            <>
              <div className="login-form-header">
                <h1>Verification failed</h1>
                <p>{message}</p>
              </div>

              <form onSubmit={handleResend} className="login-form">
                <div className="form-group">
                  <label htmlFor="resendEmail" className="form-label">Resend verification email</label>
                  <div className="input-wrapper">
                    <input
                      id="resendEmail"
                      type="email"
                      className="form-input"
                      placeholder="name@organisation.com"
                      value={resendEmail}
                      onChange={(e) => setResendEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {resendStatus && (
                  <p style={{ color: '#0EA5E9', fontSize: '0.875rem', margin: '0 0 4px' }}>{resendStatus}</p>
                )}

                <button type="submit" className="login-button" disabled={resending}>
                  {resending ? 'Sending…' : 'Resend verification email'}
                </button>
              </form>

              <div className="login-form-footer">
                <p><a href="/">Back to sign in</a></p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default VerifyEmail;
