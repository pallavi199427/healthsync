import { useEffect, useState } from 'react';
import {
  ClinicalAlert,
  ClinicalProblem,
  extractClinicalSignals,
  fetchClinicalAlerts,
  fetchClinicalProblems,
  updateClinicalAlert,
  updateClinicalProblem,
} from '../services/clinicalService';
import { logger } from '../utils/logger';
import './ClinicalSafetyPanel.css';

interface ClinicalSafetyPanelProps {
  userId: string;
  currentUserName: string;
}

function ClinicalSafetyPanel({ userId, currentUserName }: ClinicalSafetyPanelProps) {
  const [alerts, setAlerts] = useState<ClinicalAlert[]>([]);
  const [problems, setProblems] = useState<ClinicalProblem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [alertRows, problemRows] = await Promise.all([
        fetchClinicalAlerts(userId),
        fetchClinicalProblems(userId),
      ]);
      setAlerts(alertRows);
      setProblems(problemRows);
    } catch (error) {
      logger.error('Failed to load clinical safety data:', error);
      setAlerts([]);
      setProblems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [userId]);

  const runExtraction = async () => {
    setSyncing(true);
    try {
      const result = await extractClinicalSignals(userId);
      setAlerts(result.alerts);
      setProblems(result.problems);
      await load();
    } catch (error) {
      logger.error('Clinical extraction failed:', error);
    } finally {
      setSyncing(false);
    }
  };

  const handleAlert = async (alertId: number, action: 'acknowledge' | 'resolve' | 'dismiss') => {
    await updateClinicalAlert(alertId, action, currentUserName);
    await load();
  };

  const handleProblem = async (problemId: number, action: 'accept' | 'dismiss' | 'resolve') => {
    await updateClinicalProblem(problemId, action, currentUserName);
    await load();
  };

  if (loading) {
    return <div className="csp-shell"><div className="csp-loading">Loading clinical safety data...</div></div>;
  }

  return (
    <div className="csp-shell">
      <div className="csp-header">
        <div>
          <h2>Clinical Safety</h2>
          <p>Structured problems and alerts extracted from reports, questionnaire answers, and CGM data.</p>
        </div>
        <button className="csp-primary" onClick={runExtraction} disabled={syncing}>
          {syncing ? 'Extracting...' : 'Run Extraction'}
        </button>
      </div>

      <section className="csp-section">
        <div className="csp-section-title">Active Alerts</div>
        {alerts.length === 0 ? (
          <div className="csp-empty">No active clinical alerts.</div>
        ) : (
          <div className="csp-list">
            {alerts.map(alert => (
              <article key={alert.id} className={`csp-item csp-alert csp-${alert.severity}`}>
                <div className="csp-item-main">
                  <div className="csp-item-top">
                    <span className="csp-badge">{alert.severity}</span>
                    <span className="csp-muted">{alert.status}</span>
                  </div>
                  <h3>{alert.title}</h3>
                  <p>{alert.message}</p>
                  <Evidence evidence={alert.evidence_json} />
                </div>
                <div className="csp-actions">
                  {alert.status === 'active' && (
                    <button onClick={() => handleAlert(alert.id, 'acknowledge')}>Acknowledge</button>
                  )}
                  <button onClick={() => handleAlert(alert.id, 'resolve')}>Resolve</button>
                  <button onClick={() => handleAlert(alert.id, 'dismiss')}>Dismiss</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="csp-section">
        <div className="csp-section-title">Clinical Problems</div>
        {problems.length === 0 ? (
          <div className="csp-empty">No active clinical problems.</div>
        ) : (
          <div className="csp-list">
            {problems.map(problem => (
              <article key={problem.id} className={`csp-item csp-problem csp-${problem.severity}`}>
                <div className="csp-item-main">
                  <div className="csp-item-top">
                    <span className="csp-badge">{problem.severity}</span>
                    <span className="csp-muted">{problem.source} / {problem.review_status}</span>
                  </div>
                  <h3>{problem.problem_name}</h3>
                  <p>Status: {problem.status.replace('_', ' ')}</p>
                  <Evidence evidence={problem.evidence_json} />
                </div>
                <div className="csp-actions">
                  {problem.review_status === 'pending' && (
                    <button onClick={() => handleProblem(problem.id, 'accept')}>Accept</button>
                  )}
                  <button onClick={() => handleProblem(problem.id, 'resolve')}>Resolve</button>
                  <button onClick={() => handleProblem(problem.id, 'dismiss')}>Dismiss</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Evidence({ evidence }: { evidence: Record<string, unknown> }) {
  const entries = Object.entries(evidence).filter(([, value]) => value !== null && value !== undefined && value !== '');
  if (entries.length === 0) return null;
  return (
    <dl className="csp-evidence">
      {entries.slice(0, 5).map(([key, value]) => (
        <div key={key}>
          <dt>{key.replace(/_/g, ' ')}</dt>
          <dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export default ClinicalSafetyPanel;
