import { useEffect, useState } from 'react';
import { getSystemStatus, SystemCheck, SystemStatusReport, CheckStatus } from '../services/systemStatusAdminService';
import { ApiCallError } from '../services/apiClient';
import { Icon, Pill } from './shared/primitives';

const CHECK_LABELS: Record<string, string> = {
  database: 'Database',
  cron_phase_evaluation: 'Nightly Phase Evaluation',
  cron_erasure_finalization: 'Nightly Erasure Finalization',
  jwt_secret: 'JWT Secret',
  cognito: 'Cognito (Patient Auth)',
  s3: 'S3 Storage',
  google_calendar: 'Google Calendar',
  turn_server: 'TURN Server (Video Calls)',
  food_worker: 'Food Worker (OpenAI/Gemini)',
  openai: 'OpenAI',
  gemini: 'Gemini',
  razorpay: 'Razorpay',
  smtp: 'SMTP / Email',
  revival_api: 'Revival365 API',
};

const CHECK_ORDER = [
  'database',
  'cron_phase_evaluation', 'cron_erasure_finalization',
  'jwt_secret', 'cognito', 'google_calendar', 'turn_server', 'food_worker',
  's3', 'smtp', 'razorpay', 'openai', 'gemini', 'revival_api',
];

// Load-bearing infra checks (Redis, connection pool, scheduler) still run
// server-side but aren't day-to-day useful to an admin, so they're hidden here.
const HIDDEN_CHECKS = new Set(['redis', 'connection_pool', 'scheduler']);

const STATUS_TONE: Record<CheckStatus, 'success' | 'warning' | 'critical'> = {
  ok: 'success',
  degraded: 'warning',
  down: 'critical',
};

const STATUS_LABEL: Record<CheckStatus, string> = {
  ok: 'Healthy',
  degraded: 'Degraded',
  down: 'Down',
};

function orderedChecks(checks: Record<string, SystemCheck>): [string, SystemCheck][] {
  const visible = Object.keys(checks).filter(key => !HIDDEN_CHECKS.has(key));
  const known = CHECK_ORDER.filter(key => visible.includes(key)).map(key => [key, checks[key]] as [string, SystemCheck]);
  const rest = visible.filter(key => !CHECK_ORDER.includes(key)).map(key => [key, checks[key]] as [string, SystemCheck]);
  return [...known, ...rest];
}

function CheckCard({ name, check }: { name: string; check: SystemCheck }) {
  const label = CHECK_LABELS[name] || name;
  return (
    <div style={{
      background: 'var(--r365-bg-surface)', borderRadius: 'var(--r365-radius-xl)', padding: 16,
      border: '1px solid var(--r365-border)', boxShadow: 'var(--r365-shadow-xs)',
      display: 'flex', flexDirection: 'column', gap: 8, position: 'relative', overflow: 'hidden',
    }}>
      <div style={{
        position: 'absolute', left: 0, top: 0, bottom: 0, width: 3,
        background: check.status === 'ok' ? 'var(--r365-success)' : check.status === 'degraded' ? 'var(--r365-warning)' : 'var(--r365-critical)',
      }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ font: '600 11px/1 var(--r365-font-sans)', color: 'var(--r365-fg-3)', textTransform: 'uppercase', letterSpacing: '.4px' }}>
          {label}
        </span>
        <Pill tone={STATUS_TONE[check.status]}>{STATUS_LABEL[check.status]}</Pill>
      </div>
      <div style={{ font: '500 12px/1.4 var(--r365-font-sans)', color: 'var(--r365-fg-2)' }}>{check.message}</div>
      {typeof check.latencyMs === 'number' && (
        <div style={{ font: '500 11px/1 var(--r365-font-sans)', color: 'var(--r365-fg-4)' }}>{check.latencyMs} ms</div>
      )}
      {check.details && (
        <pre style={{
          font: '400 10.5px/1.4 monospace', color: 'var(--r365-fg-4)', background: 'var(--r365-bg-app)',
          borderRadius: 6, padding: 8, margin: 0, overflowX: 'auto', maxHeight: 120,
        }}>
          {JSON.stringify(check.details, null, 2)}
        </pre>
      )}
    </div>
  );
}

function SystemStatusDashboard() {
  const [report, setReport] = useState<SystemStatusReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setReport(await getSystemStatus());
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load system status');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ padding: '0 4px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        {report && (
          <Pill tone={STATUS_TONE[report.status]} style={{ fontSize: 13, padding: '6px 14px' }}>
            System {STATUS_LABEL[report.status]}
          </Pill>
        )}
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none',
            border: '1px solid var(--r365-border)', borderRadius: 6, padding: '7px 14px',
            font: '600 12.5px/1 var(--r365-font-sans)', color: 'var(--r365-brand)',
            cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1,
          }}
        >
          <Icon name="chart" size={14} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div style={{
          background: 'var(--r365-critical-soft)', color: 'var(--r365-critical-deep)',
          border: '1px solid #FECACA', borderRadius: 'var(--r365-radius-md)',
          padding: '10px 14px', marginBottom: 16, fontSize: '0.875rem',
        }}>
          {error}
        </div>
      )}

      {loading && !report ? (
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--r365-fg-3)' }}>Loading system status…</div>
      ) : report ? (
        <>
          <div style={{ font: '500 12px/1 var(--r365-font-sans)', color: 'var(--r365-fg-4)', marginBottom: 14 }}>
            Last checked {new Date(report.timestamp).toLocaleString()}
          </div>
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12,
          }}>
            {orderedChecks(report.checks).map(([name, check]) => (
              <CheckCard key={name} name={name} check={check} />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default SystemStatusDashboard;
