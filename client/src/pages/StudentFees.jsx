/**
 * Student fee records (own data only): total semester fee, paid, remaining, next payment, scholarships, each
 * voucher with its installment schedule, choosing an installment plan (spec v2 Phase 12), PDF, paying online and
 * the payment history.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Award, CalendarClock, CreditCard, Download, Layers, Wallet, X } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as fin from '../lib/financeStore';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

function Schedule({ rows }) {
  return (
    <div className="overflow-x-auto mt-3">
      <table className="w-full text-sm fee-schedule">
        <thead><tr className="text-left text-gray-500 border-b"><th className="py-1.5">#</th><th>Due date</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th className="text-right">Status</th></tr></thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.no} className="border-b last:border-0">
              <td className="py-1.5">{i.no}</td>
              <td>{fmtDate(i.dueDate)}</td>
              <td className="text-right">{fin.rs(i.amount)}</td>
              <td className="text-right">{i.paid !== undefined ? fin.rs(i.paid) : '—'}</td>
              <td className="text-right">{i.status ? <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${fin.INSTALLMENT_STYLE[i.status] || ''}`}>{i.status}</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PlanChooser({ voucher, onClose, onChosen }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // A late or repeated response must not undo a plan the student has already clicked.
    let live = true;
    fin.myPlanOptions(voucher._id).then((d) => { if (!live) return; setData(d); setPick((p) => p || d.options.find((o) => o.available)?.planId || ''); }).catch((e) => live && setErr(friendlyError(e)));
    return () => { live = false; };
  }, [voucher._id]);
  const chosen = data?.options.find((o) => o.planId === pick);
  async function save() {
    if (!chosen || !window.confirm(`Pay ${voucher.voucherNo} as "${chosen.name}"? You cannot change this yourself later.`)) return;
    setSaving(true); setErr('');
    try { const r = await fin.chooseMyPlan(voucher._id, pick); onChosen(r.item, chosen.name); } catch (e) { setErr(friendlyError(e)); } finally { setSaving(false); }
  }
  return (
    <section className="fee-plans mt-3" aria-label="Choose an installment plan">
      <div className="flex justify-between items-center gap-2 mb-2">
        <h4 className="font-semibold text-[#1e2f4d]">Choose how to pay {fin.rs(voucher.payable)}</h4>
        <button type="button" className="text-sm text-gray-600 inline-flex items-center gap-1" onClick={onClose}><X className="w-4 h-4" /> Close</button>
      </div>
      <ErrorState message={err} />
      {!data ? !err && <LoadingState /> : !data.canChoose ? <p className="text-sm text-gray-600">{data.reason}</p> : (
        <>
          <div className="fee-plan-grid" role="radiogroup" aria-label="Installment plans">
            {data.options.map((o) => (
              <label key={o.planId} className={`fee-plan ${pick === o.planId ? 'is-on' : ''} ${o.available ? '' : 'is-off'}`}>
                <input type="radio" name={`plan-${voucher._id}`} className="sr-only" value={o.planId} checked={pick === o.planId} disabled={!o.available} onChange={() => setPick(o.planId)} />
                <strong>{o.name}</strong>
                <span className="text-xs text-gray-500">{o.available ? fin.planText(o) : o.reason}</span>
                {o.available && <span className="text-xs text-gray-600">{o.schedule.map((s) => `${fin.rs(s.amount)} · ${fmtDate(s.dueDate)}`).join('\n')}</span>}
              </label>
            ))}
          </div>
          {chosen && <Schedule rows={chosen.schedule.map((s) => ({ ...s, paid: undefined }))} />}
          <div className="flex justify-end gap-2 mt-3">
            <button type="button" className="border px-3 py-1.5 rounded text-sm" onClick={onClose}>Cancel</button>
            <button type="button" className="feham-btn text-sm px-3 py-1.5" disabled={!chosen || saving} onClick={save}>{saving ? 'Saving…' : 'Confirm plan'}</button>
          </div>
        </>
      )}
    </section>
  );
}

export default function StudentFeesPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(null);
  const [choosing, setChoosing] = useState(null);
  const [params] = useSearchParams();
  const load = useCallback(() => fin.myFees().then(setData).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (params.get('paid')) setMsg(`Payment for ${params.get('paid')} received. It may take a moment to appear.`); }, [params]);

  async function pay(v, scope) {
    const amount = scope === 'installment' ? v.nextInstallment.amount : v.outstanding;
    if (!window.confirm(`Pay ${fin.rs(amount)} online for ${v.voucherNo}${scope === 'installment' && v.nextInstallment.no ? ` (installment ${v.nextInstallment.no} of ${v.nextInstallment.of})` : ''}?`)) return;
    setBusy(`${v._id}${scope}`); setErr(''); setMsg('');
    try {
      const r = await fin.payOnline(v._id, scope);
      if (r.checkoutUrl) { window.location.href = r.checkoutUrl; return; }
      setMsg(`Paid ${fin.rs(r.payment.amount)} — receipt ${r.payment.receiptNo}${r.demo ? ' (demo payment, no money moved)' : ''}.`);
      load();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(null); }
  }

  const next = data?.upcoming?.[0];
  const activeConcessions = (data?.concessions || []).filter((c) => c.status === 'Active');
  return (
    <AppShell kicker="Student" title="Fee records" subtitle="Your semester fee, installments, scholarships and payments." links={[{ to: '/student/fees', label: 'Fee records', icon: <Wallet className="w-4 h-4" /> }]}>
      <ErrorState message={err} />
      {msg && <p className="feham-card p-3 mb-4 text-sm text-emerald-800 bg-emerald-50" role="status">{msg}</p>}
      {!data ? !err && <LoadingState /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <div className="feham-stat"><p className="feham-stat-value">{fin.rs(data.totals.billed)}</p><p className="feham-stat-label">Total fee</p></div>
            <div className="feham-stat"><p className="feham-stat-value">{fin.rs(data.totals.paid)}</p><p className="feham-stat-label">Paid</p></div>
            <div className="feham-stat"><p className={`feham-stat-value ${data.totals.outstanding ? 'text-red-700' : ''}`}>{fin.rs(data.totals.outstanding)}</p><p className="feham-stat-label">Remaining</p></div>
            <div className="feham-stat">
              <p className={`feham-stat-value ${next?.overdue ? 'text-red-700' : ''}`}>{next ? fin.rs(next.amount) : '—'}</p>
              <p className="feham-stat-label">{next ? `Next payment · ${next.overdue ? 'was due' : 'due'} ${fmtDate(next.dueDate)}` : 'Nothing due'}</p>
            </div>
          </div>
          {data.totals.overdue > 0 && (
            <p className="feham-alert feham-alert-error mb-4 flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> You have an overdue payment. A late fine is added every day until it is paid.</p>
          )}
          {activeConcessions.length > 0 && (
            <div className="feham-card p-3 mb-4 flex flex-wrap items-center gap-2 text-sm">
              <Award className="w-4 h-4 text-[#0f766e]" />
              {activeConcessions.map((c) => (
                <span key={c._id} className="fee-chip">{c.kind}: {c.title} — {c.percent ? `${c.percent}%` : fin.rs(c.amount)}{c.semester ? ` (${c.semester})` : ' (every semester)'}</span>
              ))}
            </div>
          )}
          {data.upcoming?.length > 1 && (
            <details className="feham-card p-3 mb-4 text-sm">
              <summary className="cursor-pointer font-medium inline-flex items-center gap-2"><CalendarClock className="w-4 h-4" /> Upcoming payments ({data.upcoming.length})</summary>
              <ul className="mt-2 space-y-1">
                {data.upcoming.map((u) => (
                  <li key={u.voucherId} className="flex flex-wrap justify-between gap-2"><span>{u.title}{u.installment?.no ? ` · installment ${u.installment.no} of ${u.installment.of}` : ''}</span><span className={u.overdue ? 'text-red-700 font-semibold' : ''}>{fin.rs(u.amount)} · {fmtDate(u.dueDate)}</span></li>
                ))}
              </ul>
            </details>
          )}
          <h3 className="font-display font-bold text-lg text-gray-700 mb-2">Vouchers</h3>
          {data.vouchers.length === 0 ? <EmptyState title="No fee vouchers yet" /> : (
            <div className="space-y-3 mb-8">
              {data.vouchers.map((v) => (
                <article key={v._id} className="feham-card p-4">
                  <div className="flex flex-wrap justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-800">{v.title}</p>
                      <p className="text-xs text-gray-500">{v.voucherNo} · issued {fmtDate(v.issueDate)} · {v.installments ? `next due ${fmtDate(v.dueDate)}` : `due ${fmtDate(v.dueDate)}`}</p>
                      <p className="text-xs text-gray-500 mt-1">{v.items.map((i) => `${i.head} ${fin.rs(i.amount)}`).join(' · ')}{v.discount ? ` · ${v.concessions?.length ? v.concessions.map((c) => c.title).join(', ') : 'discount'} −${fin.rs(v.discount)}` : ''}{v.fine ? ` · late fine ${fin.rs(v.fine)}` : ''}</p>
                      {v.plan && <p className="text-xs mt-1 inline-flex items-center gap-1 text-[#0f766e]"><Layers className="w-3.5 h-3.5" /> {v.plan.name}{v.plan.byOffice ? ' (set by the Accounts office)' : ''}</p>}
                    </div>
                    <div className="text-right">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${fin.STATUS_STYLE[v.displayStatus] || ''}`}>{v.displayStatus}</span>
                      <p className="text-lg font-bold text-[#1e2f4d] mt-1">{fin.rs(v.outstanding)}</p>
                      <p className="text-xs text-gray-500">left of {fin.rs(v.payable)}</p>
                    </div>
                  </div>
                  {v.installments && <Schedule rows={v.installments} />}
                  {choosing === v._id && (
                    <PlanChooser voucher={v} onClose={() => setChoosing(null)} onChosen={(_, name) => { setChoosing(null); setMsg(`${v.voucherNo} will be paid as "${name}".`); load(); }} />
                  )}
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" className="border px-3 py-1.5 rounded text-sm inline-flex items-center gap-1" onClick={() => fin.myVoucherPdf(v._id, v.voucherNo).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> Voucher PDF</button>
                    {v.canChoosePlan && choosing !== v._id && (
                      <button type="button" className="border border-[#0f766e] text-[#0f766e] px-3 py-1.5 rounded text-sm inline-flex items-center gap-1" onClick={() => setChoosing(v._id)}><Layers className="w-4 h-4" /> Choose installment plan</button>
                    )}
                    {v.outstanding > 0 && v.status !== 'Cancelled' && data.onlinePayments !== 'off' && (
                      <>
                        {v.nextInstallment?.no && v.nextInstallment.amount < v.outstanding && (
                          <button type="button" className="feham-btn text-sm px-3 py-1.5" disabled={!!busy} onClick={() => pay(v, 'installment')}>
                            <CreditCard className="w-4 h-4" /> {busy === `${v._id}installment` ? 'Paying…' : `Pay installment ${v.nextInstallment.no} (${fin.rs(v.nextInstallment.amount)})`}
                          </button>
                        )}
                        <button type="button" className={v.nextInstallment?.no && v.nextInstallment.amount < v.outstanding ? 'border px-3 py-1.5 rounded text-sm inline-flex items-center gap-1' : 'feham-btn text-sm px-3 py-1.5'} disabled={!!busy} onClick={() => pay(v, 'all')}>
                          <CreditCard className="w-4 h-4" /> {busy === `${v._id}all` ? 'Paying…' : v.installments ? `Pay all (${fin.rs(v.outstanding)})` : 'Pay online'}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <h3 className="font-display font-bold text-lg text-gray-700 mb-2">Payment history</h3>
          {data.payments.length === 0 ? <EmptyState title="No payments yet" /> : (
            <div className="feham-card p-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Date</th><th>Receipt</th><th>Voucher</th><th>Method</th><th className="text-right">Amount</th></tr></thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p._id} className="border-b"><td className="py-2 whitespace-nowrap">{fmtDate(p.paidAt)}</td><td>{p.receiptNo}</td><td>{p.voucherNo}<div className="text-xs text-gray-400">{p.voucherTitle}</div></td><td>{p.method}{p.reference && p.reference.includes('installment') ? <div className="text-xs text-gray-400">{p.reference.split('· ')[1]}</div> : null}</td><td className="text-right font-semibold">{fin.rs(p.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
