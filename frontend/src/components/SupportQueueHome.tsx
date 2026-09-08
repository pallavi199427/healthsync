import { useEffect, useState } from 'react';
import { Patient } from '../types';
import { StatCard, Pill } from './shared/primitives';
import { getSupportQueue, SupportQueue, SupportQueueCategory, SupportQueueItem } from '../services/supportQueueService';
import { ApiCallError } from '../services/apiClient';

interface SupportQueueHomeProps {
  patients: Patient[];
  onPatientSelect: (patient: Patient, initialPage: 'support') => void;
}

const CATEGORY_META: Record<SupportQueueCategory, { label: string; icon: string; accent: string; soft: string; pillTone: 'critical' | 'warning' | 'info' }> = {
  unpaid_plan: { label: 'Unpaid Plans', icon: 'alert', accent: 'var(--r365-warning)', soft: 'var(--r365-warning-soft)', pillTone: 'warning' },
  kit_pending: { label: 'Kits Pending', icon: 'pill', accent: 'var(--r365-info)', soft: 'var(--r365-info-soft)', pillTone: 'info' },
  lab_pending: { label: 'Labs Pending', icon: 'calendar', accent: 'var(--r365-violet)', soft: 'var(--r365-violet-soft)', pillTone: 'info' },
  payment_failed: { label: 'Failed Payments', icon: 'alert', accent: 'var(--r365-critical)', soft: 'var(--r365-critical-soft)', pillTone: 'critical' },
};

function daysAgo(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}

function SupportQueueHome({ patients, onPatientSelect }: SupportQueueHomeProps) {
  const [queue, setQueue] = useState<SupportQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<SupportQueueCategory | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        setQueue(await getSupportQueue());
      } catch (err) {
        setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load support queue');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  function handleRowClick(item: SupportQueueItem) {
    const patient = patients.find(p => p.id === String(item.user_id));
    if (patient) onPatientSelect(patient, 'support');
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--r365-fg-3)' }}>Loading support queue…</div>;
  if (error) return <div style={{ padding: 20, color: 'var(--r365-critical-deep)' }}>{error}</div>;
  if (!queue) return null;

  const tiles: { key: SupportQueueCategory; count: number }[] = [
    { key: 'unpaid_plan', count: queue.counts.unpaid_plans },
    { key: 'kit_pending', count: queue.counts.kits_pending },
    { key: 'lab_pending', count: queue.counts.labs_pending },
    { key: 'payment_failed', count: queue.counts.failed_payments },
  ];

  const visibleItems = filter ? queue.items.filter(i => i.category === filter) : queue.items;

  return (
    <div className="ps-content">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 20 }}>
        {tiles.map(t => {
          const meta = CATEGORY_META[t.key];
          return (
            <div
              key={t.key}
              onClick={() => setFilter(filter === t.key ? null : t.key)}
              title={`View ${meta.label}`}
              style={{
                cursor: 'pointer',
                outline: filter === t.key ? `2px solid ${meta.accent}` : 'none',
                borderRadius: 'var(--r365-radius-xl)',
                transition: 'transform var(--r365-timing-base)',
              }}
              onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-2px)')}
              onMouseLeave={e => (e.currentTarget.style.transform = '')}
            >
              <StatCard label={meta.label} value={t.count} icon={meta.icon} accent={meta.accent} soft={meta.soft} />
            </div>
          );
        })}
      </div>

      {visibleItems.length === 0 ? (
        <div className="ps-home-all-stable">
          <div className="ps-home-stable-banner">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <span>Nothing pending{filter ? ` in ${CATEGORY_META[filter].label}` : ''} — support queue is clear</span>
          </div>
        </div>
      ) : (
        <div style={{ background: 'var(--r365-bg-surface)', border: '1px solid var(--r365-border)', borderRadius: 'var(--r365-radius-lg)', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr>
                {['Patient', 'Category', 'Reason', 'Pending'].map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '10px 16px', background: 'var(--r365-bg-subtle)', color: 'var(--r365-fg-3)', fontWeight: 600, fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.03em', borderBottom: '1px solid var(--r365-border)' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item, i) => (
                <tr
                  key={`${item.category}-${item.user_id}-${i}`}
                  onClick={() => handleRowClick(item)}
                  style={{ cursor: 'pointer', borderBottom: '1px solid var(--r365-border-soft)' }}
                >
                  <td style={{ padding: '10px 16px', color: 'var(--r365-fg-2)' }}>{item.patient_name}</td>
                  <td style={{ padding: '10px 16px' }}>
                    <Pill tone={CATEGORY_META[item.category].pillTone}>{CATEGORY_META[item.category].label}</Pill>
                  </td>
                  <td style={{ padding: '10px 16px', color: 'var(--r365-fg-2)' }}>{item.reason}</td>
                  <td style={{ padding: '10px 16px', color: 'var(--r365-fg-3)' }}>{daysAgo(item.pending_since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default SupportQueueHome;
