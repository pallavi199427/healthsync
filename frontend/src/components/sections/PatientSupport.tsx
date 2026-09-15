import { Fragment, useEffect, useState } from 'react';
import { Patient, DashboardConfig } from '../../types';
import {
  getSupportSummary,
  createPlan,
  activatePlan,
  expirePlan,
  recordManualPayment,
  createKitOrder,
  updateKitOrder,
  createWelcomeCall,
  updateWelcomeCall,
  scheduleBloodTest,
  updateBloodTest,
  uploadLabReport,
  requestRefund,
  listPlans,
  SupportSummary,
  Plan,
  TEST_TYPE_CATALOG,
  VENDOR_CATALOG,
} from '../../services/patientSupportService';
import { ApiCallError } from '../../services/apiClient';
import './PatientSupport.css';

interface PatientSupportProps {
  patient: Patient;
  config: DashboardConfig;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatMoney(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function PatientSupport({ patient, config }: PatientSupportProps) {
  const [summary, setSummary] = useState<SupportSummary | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedPlanId, setSelectedPlanId] = useState<number | ''>('');
  const [planReason, setPlanReason] = useState('');

  const [refundOpenFor, setRefundOpenFor] = useState<number | null>(null);
  const [refundReason, setRefundReason] = useState('');

  const [showManualPayment, setShowManualPayment] = useState(false);
  const [mpAmount, setMpAmount] = useState('');
  const [mpMethod, setMpMethod] = useState('cash');
  const [mpNote, setMpNote] = useState('');

  const [editKitOrderId, setEditKitOrderId] = useState<number | null>(null);
  const [ktStatus, setKtStatus] = useState('dispatched');
  const [ktCourier, setKtCourier] = useState('');
  const [ktTracking, setKtTracking] = useState('');
  const [ktUrl, setKtUrl] = useState('');

  const [editCallId, setEditCallId] = useState<number | null>(null);
  const [callStatus, setCallStatus] = useState('completed');
  const [callOutcome, setCallOutcome] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [callDuration, setCallDuration] = useState('');
  const [callCallerName, setCallCallerName] = useState('');
  const [callReason, setCallReason] = useState('');

  const [btVendor, setBtVendor] = useState(VENDOR_CATALOG[0]);
  const [btVendorOther, setBtVendorOther] = useState('');
  const [btTestType, setBtTestType] = useState(TEST_TYPE_CATALOG[0].value);
  const [btTestTypeOther, setBtTestTypeOther] = useState('');
  const [btScheduledAt, setBtScheduledAt] = useState('');
  const [btLocation, setBtLocation] = useState('');

  const [uploadOpenFor, setUploadOpenFor] = useState<number | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadHba1c, setUploadHba1c] = useState('');
  const [uploadFastingGlucose, setUploadFastingGlucose] = useState('');

  async function reload() {
    setLoading(true);
    setError(null);
    try {
      const [s, p] = await Promise.all([getSupportSummary(patient.id), listPlans()]);
      setSummary(s);
      setPlans(p);
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Failed to load support data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id]);

  async function withBusy(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setError(err instanceof ApiCallError ? err.apiError.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  if (config.role !== 'program_admin') {
    return (
      <div className="pts-lockout">
        <div className="pts-lockout-card">
          <h3>Insufficient Privileges</h3>
          <p>Patient support tools require Program Admin clearance. Contact your system administrator.</p>
        </div>
      </div>
    );
  }

  if (loading) return <div className="pts-loading">Loading support data…</div>;

  const plan = summary?.plan;

  return (
    <div className="pts-root">
      {error && <div className="pts-error">{error}</div>}

      {/* Plan & Payments */}
      <section className="pts-section">
        <h3 className="pts-section-title">Plan &amp; Payments</h3>

        {plan ? (
          <div className="pts-card">
            <div className="pts-plan-row">
              <div>
                <strong>{plan.name}</strong>
                <span className={`pts-status-pill pts-status-${plan.userPlanStatus}`}>{plan.userPlanStatus}</span>
              </div>
              <div className="pts-plan-meta">
                {formatMoney(plan.priceInr)} · {plan.durationDays} days · started {formatDate(plan.startedAt)} · expires {formatDate(plan.expiresAt)}
              </div>
            </div>
            <input
              className="pts-reason-input"
              placeholder="Reason for this action (optional, recorded on the plan)"
              value={planReason}
              onChange={e => setPlanReason(e.target.value)}
            />
            <div className="pts-actions">
              {plan.userPlanStatus !== 'active' && (
                <button
                  disabled={busy}
                  onClick={() => void withBusy(async () => {
                    await activatePlan(patient.id, plan.userPlanId, planReason || undefined);
                    setPlanReason('');
                  })}
                >
                  Activate Plan
                </button>
              )}
              {plan.userPlanStatus === 'active' && (
                <button
                  disabled={busy}
                  onClick={() => void withBusy(async () => {
                    await expirePlan(patient.id, plan.userPlanId, planReason || undefined);
                    setPlanReason('');
                  })}
                >
                  Expire Plan
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="pts-card pts-empty-plan">
            <p>No plan on file.</p>
            <div className="pts-actions">
              <select value={selectedPlanId} onChange={e => setSelectedPlanId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Select a plan…</option>
                {plans.map(p => (
                  <option key={p.id} value={p.id}>{p.name} — {formatMoney(p.priceInr)}</option>
                ))}
              </select>
              <input
                className="pts-reason-input"
                placeholder="Reason (optional)"
                value={planReason}
                onChange={e => setPlanReason(e.target.value)}
              />
              <button
                disabled={busy || !selectedPlanId}
                onClick={() => void withBusy(async () => {
                  await createPlan(patient.id, selectedPlanId as number, planReason || undefined);
                  setPlanReason('');
                })}
              >
                Create Plan
              </button>
            </div>
          </div>
        )}

        <div className="pts-table-wrap">
          <table className="pts-table">
            <thead><tr><th>Amount</th><th>Status</th><th>Method</th><th>Note</th><th>Paid</th><th>Action</th></tr></thead>
            <tbody>
              {(summary?.payments || []).length === 0 && (
                <tr><td colSpan={6} className="pts-empty-row">No payments recorded</td></tr>
              )}
              {(summary?.payments || []).map(p => (
                <Fragment key={p.id}>
                  <tr>
                    <td>{formatMoney(p.amountInr)}</td>
                    <td><span className={`pts-status-pill pts-status-${p.status}`}>{p.status}</span></td>
                    <td>{p.paymentMethod || '—'}</td>
                    <td>{p.note || '—'}</td>
                    <td>{formatDate(p.paidAt)}</td>
                    <td>
                      {p.status === 'captured' && (
                        <button
                          className="pts-refund-btn"
                          disabled={busy}
                          onClick={() => setRefundOpenFor(refundOpenFor === p.id ? null : p.id)}
                        >
                          Refund
                        </button>
                      )}
                    </td>
                  </tr>
                  {refundOpenFor === p.id && (
                    <tr className="pts-inline-form-row">
                      <td colSpan={6}>
                        <div className="pts-inline-form">
                          <input
                            placeholder="Refund reason (required)"
                            value={refundReason}
                            onChange={e => setRefundReason(e.target.value)}
                          />
                          <button
                            className="pts-refund-btn"
                            disabled={busy || !refundReason.trim()}
                            onClick={() => void withBusy(async () => {
                              await requestRefund(patient.id, p.id, p.amountInr, refundReason);
                              setRefundOpenFor(null);
                              setRefundReason('');
                            })}
                          >
                            Confirm Refund
                          </button>
                          <button onClick={() => { setRefundOpenFor(null); setRefundReason(''); }}>Cancel</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pts-form-row">
          <button onClick={() => setShowManualPayment(!showManualPayment)}>
            {showManualPayment ? 'Cancel' : 'Record Manual Payment'}
          </button>
        </div>
        {showManualPayment && (
          <div className="pts-inline-form">
            <input placeholder="Amount (₹)" type="number" value={mpAmount} onChange={e => setMpAmount(e.target.value)} />
            <select value={mpMethod} onChange={e => setMpMethod(e.target.value)}>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="other">Other</option>
            </select>
            <input placeholder="Note (optional)" value={mpNote} onChange={e => setMpNote(e.target.value)} />
            <button
              disabled={busy || !plan || !mpAmount}
              onClick={() => void withBusy(async () => {
                await recordManualPayment(patient.id, {
                  user_plan_id: plan!.userPlanId,
                  amount: Number(mpAmount),
                  method: mpMethod,
                  note: mpNote || undefined,
                });
                setShowManualPayment(false);
                setMpAmount('');
                setMpNote('');
              })}
            >
              Save Payment
            </button>
          </div>
        )}
      </section>

      {/* Kit Delivery */}
      <section className="pts-section">
        <h3 className="pts-section-title">Kit Delivery</h3>
        <div className="pts-table-wrap">
          <table className="pts-table">
            <thead><tr><th>Type</th><th>Status</th><th>Courier</th><th>Tracking</th><th>Dispatched</th><th>Delivered</th><th>Action</th></tr></thead>
            <tbody>
              {(summary?.kit_orders || []).length === 0 && (
                <tr><td colSpan={7} className="pts-empty-row">No kit orders</td></tr>
              )}
              {(summary?.kit_orders || []).map(k => (
                <Fragment key={k.id}>
                  <tr>
                    <td>{k.isReplacement ? 'Replacement' : 'Initial'}</td>
                    <td><span className={`pts-status-pill pts-status-${k.status}`}>{k.status}</span></td>
                    <td>{k.courierName || '—'}</td>
                    <td>{k.trackingNumber ? (k.trackingUrl ? <a href={k.trackingUrl} target="_blank" rel="noreferrer">{k.trackingNumber}</a> : k.trackingNumber) : '—'}</td>
                    <td>{formatDate(k.dispatchedAt)}</td>
                    <td>{formatDate(k.deliveredAt)}</td>
                    <td>
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (editKitOrderId === k.id) { setEditKitOrderId(null); return; }
                          setEditKitOrderId(k.id);
                          setKtStatus(k.status === 'pending' ? 'dispatched' : k.status);
                          setKtCourier(k.courierName || '');
                          setKtTracking(k.trackingNumber || '');
                          setKtUrl(k.trackingUrl || '');
                        }}
                      >
                        {editKitOrderId === k.id ? 'Cancel' : 'Update'}
                      </button>
                    </td>
                  </tr>
                  {editKitOrderId === k.id && (
                    <tr className="pts-inline-form-row">
                      <td colSpan={7}>
                        <div className="pts-inline-form">
                          <select value={ktStatus} onChange={e => setKtStatus(e.target.value)}>
                            <option value="dispatched">Dispatched</option>
                            <option value="delivered">Delivered</option>
                            <option value="returned">Returned</option>
                          </select>
                          <input placeholder="Courier name" value={ktCourier} onChange={e => setKtCourier(e.target.value)} />
                          <input placeholder="Tracking number" value={ktTracking} onChange={e => setKtTracking(e.target.value)} />
                          <input placeholder="Tracking URL" value={ktUrl} onChange={e => setKtUrl(e.target.value)} />
                          <button
                            disabled={busy}
                            onClick={() => void withBusy(async () => {
                              await updateKitOrder(patient.id, k.id, {
                                status: ktStatus,
                                courier_name: ktCourier || undefined,
                                tracking_number: ktTracking || undefined,
                                tracking_url: ktUrl || undefined,
                              });
                              setEditKitOrderId(null);
                            })}
                          >
                            Save
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {plan && (
          <div className="pts-form-row">
            <button
              disabled={busy}
              onClick={() => void withBusy(() =>
                createKitOrder(patient.id, { user_plan_id: plan.userPlanId, is_replacement: (summary?.kit_orders.length || 0) > 0 }).then(() => undefined)
              )}
            >
              {(summary?.kit_orders.length || 0) > 0 ? 'Send Replacement Kit' : 'Create Kit Order'}
            </button>
          </div>
        )}
      </section>

      {/* Welcome Call */}
      <section className="pts-section">
        <h3 className="pts-section-title">Welcome Call</h3>
        <div className="pts-table-wrap">
          <table className="pts-table">
            <thead><tr><th>Status</th><th>Scheduled</th><th>Completed</th><th>Caller</th><th>Outcome</th><th>Action</th></tr></thead>
            <tbody>
              {(summary?.calls || []).filter(c => c.callType === 'welcome_call').length === 0 && (
                <tr><td colSpan={6} className="pts-empty-row">No welcome call logged</td></tr>
              )}
              {(summary?.calls || []).filter(c => c.callType === 'welcome_call').map(c => (
                <Fragment key={c.id}>
                  <tr>
                    <td><span className={`pts-status-pill pts-status-${c.status}`}>{c.status}</span></td>
                    <td>{formatDateTime(c.scheduledAt)}</td>
                    <td>{formatDateTime(c.completedAt)}</td>
                    <td>{c.callerName || '—'}</td>
                    <td>{c.outcome || '—'}</td>
                    <td>
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (editCallId === c.id) { setEditCallId(null); return; }
                          setEditCallId(c.id);
                          setCallStatus(c.status === 'completed' ? 'pending' : 'completed');
                          setCallOutcome(c.outcome || '');
                          setCallNotes(c.notes || '');
                          setCallDuration(c.durationMinutes ? String(c.durationMinutes) : '');
                          setCallCallerName(c.callerName || '');
                          setCallReason('');
                        }}
                      >
                        {editCallId === c.id ? 'Cancel' : (c.status === 'completed' ? 'Revert' : 'Mark Done')}
                      </button>
                    </td>
                  </tr>
                  {editCallId === c.id && (
                    <tr className="pts-inline-form-row">
                      <td colSpan={6}>
                        <div className="pts-inline-form">
                          {callStatus === 'completed' ? (
                            <>
                              <input placeholder="Caller name" value={callCallerName} onChange={e => setCallCallerName(e.target.value)} />
                              <input placeholder="Outcome" value={callOutcome} onChange={e => setCallOutcome(e.target.value)} />
                              <input placeholder="Duration (min)" type="number" value={callDuration} onChange={e => setCallDuration(e.target.value)} />
                              <input placeholder="Notes" value={callNotes} onChange={e => setCallNotes(e.target.value)} />
                            </>
                          ) : (
                            <input placeholder="Reason for revert" value={callReason} onChange={e => setCallReason(e.target.value)} />
                          )}
                          <button
                            disabled={busy}
                            onClick={() => void withBusy(async () => {
                              await updateWelcomeCall(patient.id, c.id, {
                                status: callStatus,
                                outcome: callOutcome || undefined,
                                notes: callNotes || undefined,
                                duration_minutes: callDuration ? Number(callDuration) : undefined,
                                caller_name: callCallerName || undefined,
                                reason: callReason || undefined,
                              });
                              setEditCallId(null);
                            })}
                          >
                            Save
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {plan && (summary?.calls || []).filter(c => c.callType === 'welcome_call').length === 0 && (
          <div className="pts-form-row">
            <button
              disabled={busy}
              onClick={() => void withBusy(() =>
                createWelcomeCall(patient.id, { user_plan_id: plan.userPlanId }).then(() => undefined)
              )}
            >
              Schedule Welcome Call
            </button>
          </div>
        )}
      </section>

      {/* Lab Tests */}
      <section className="pts-section">
        <h3 className="pts-section-title">Lab Tests</h3>
        <div className="pts-table-wrap">
          <table className="pts-table">
            <thead><tr><th>Vendor</th><th>Test</th><th>Location</th><th>Status</th><th>Scheduled</th><th>Collected</th><th>Action</th></tr></thead>
            <tbody>
              {(summary?.blood_tests || []).length === 0 && (
                <tr><td colSpan={7} className="pts-empty-row">No lab tests</td></tr>
              )}
              {(summary?.blood_tests || []).map(b => (
                <Fragment key={b.id}>
                  <tr>
                    <td>{b.vendorName}</td>
                    <td className="pts-test-panel">{Array.isArray(b.testPanel) ? b.testPanel.join(', ') : '—'}</td>
                    <td>{b.collectionAddress?.label || '—'}</td>
                    <td><span className={`pts-status-pill pts-status-${b.status}`}>{b.status}</span></td>
                    <td>{formatDateTime(b.scheduledAt)}</td>
                    <td>{formatDateTime(b.collectedAt)}</td>
                    <td className="pts-lab-actions">
                      {b.status !== 'completed' && b.status !== 'sample_collected' && (
                        <button
                          disabled={busy}
                          onClick={() => void withBusy(() =>
                            updateBloodTest(patient.id, b.id, { status: 'sample_collected' }).then(() => undefined)
                          )}
                        >
                          Mark Collected
                        </button>
                      )}
                      {b.status !== 'completed' && (
                        <button
                          disabled={busy}
                          onClick={() => setUploadOpenFor(uploadOpenFor === b.id ? null : b.id)}
                        >
                          {uploadOpenFor === b.id ? 'Cancel' : 'Upload Report'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {uploadOpenFor === b.id && (
                    <tr className="pts-inline-form-row">
                      <td colSpan={7}>
                        <div className="pts-inline-form">
                          <input
                            type="file"
                            accept="application/pdf,image/png,image/jpeg"
                            onChange={e => setUploadFile(e.target.files?.[0] || null)}
                          />
                          <input placeholder="HbA1c" value={uploadHba1c} onChange={e => setUploadHba1c(e.target.value)} />
                          <input placeholder="Fasting Glucose" value={uploadFastingGlucose} onChange={e => setUploadFastingGlucose(e.target.value)} />
                          <button
                            disabled={busy || !uploadFile}
                            onClick={() => void withBusy(async () => {
                              await uploadLabReport(patient.id, b.id, uploadFile!, uploadHba1c || undefined, uploadFastingGlucose || undefined);
                              setUploadOpenFor(null);
                              setUploadFile(null);
                              setUploadHba1c('');
                              setUploadFastingGlucose('');
                            })}
                          >
                            Upload
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {plan && (
          <div className="pts-form-row pts-lab-schedule-form">
            <select value={btVendor} onChange={e => setBtVendor(e.target.value)}>
              {VENDOR_CATALOG.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
            {btVendor === 'Other' && (
              <input placeholder="Vendor name" value={btVendorOther} onChange={e => setBtVendorOther(e.target.value)} />
            )}
            <select value={btTestType} onChange={e => setBtTestType(e.target.value)}>
              {TEST_TYPE_CATALOG.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            {btTestType === 'other' && (
              <input placeholder="Test name" value={btTestTypeOther} onChange={e => setBtTestTypeOther(e.target.value)} />
            )}
            <input type="datetime-local" value={btScheduledAt} onChange={e => setBtScheduledAt(e.target.value)} />
            <input
              placeholder="Collection location (optional)"
              value={btLocation}
              onChange={e => setBtLocation(e.target.value)}
            />
            <button
              disabled={busy || (btVendor === 'Other' && !btVendorOther) || (btTestType === 'other' && !btTestTypeOther)}
              onClick={() => void withBusy(async () => {
                await scheduleBloodTest(patient.id, {
                  user_plan_id: plan.userPlanId,
                  vendor_name: btVendor === 'Other' ? btVendorOther : btVendor,
                  test_type: btTestType,
                  test_type_other: btTestType === 'other' ? btTestTypeOther : undefined,
                  scheduled_at: btScheduledAt ? new Date(btScheduledAt).toISOString() : undefined,
                  collection_address: btLocation ? { label: btLocation } : undefined,
                });
                setBtVendorOther('');
                setBtTestTypeOther('');
                setBtScheduledAt('');
                setBtLocation('');
              })}
            >
              Schedule Test
            </button>
          </div>
        )}
      </section>

      {/* Device Sync */}
      <section className="pts-section">
        <h3 className="pts-section-title">Device Sync</h3>
        <div className="pts-table-wrap">
          <table className="pts-table">
            <thead><tr><th>Device</th><th>Status</th><th>Battery</th><th>Last Mapped</th></tr></thead>
            <tbody>
              {(summary?.devices || []).length === 0 && (
                <tr><td colSpan={4} className="pts-empty-row">No devices on file</td></tr>
              )}
              {(summary?.devices || []).map((d, i) => (
                <tr key={i}>
                  <td>{d.deviceType}</td>
                  <td><span className={`pts-status-pill pts-status-${d.status}`}>{d.status}</span></td>
                  <td>{d.batteryLevel != null ? `${d.batteryLevel}%` : '—'}</td>
                  <td>{formatDate(d.mappedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default PatientSupport;
