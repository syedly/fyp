/** Student fee records: outstanding dues, vouchers (PDF, pay online) and payment history. Own data only. */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CreditCard, Download, Wallet } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as fin from '../lib/financeStore';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

export default function StudentFeesPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(null);
  const [params] = useSearchParams();
  const load = useCallback(() => fin.myFees().then(setData).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (params.get('paid')) setMsg(`Payment for ${params.get('paid')} received. It may take a moment to appear.`); }, [params]);

  async function pay(v) {
    if (!window.confirm(`Pay ${fin.rs(v.outstanding)} online for ${v.voucherNo}?`)) return;
    setBusy(v._id); setErr(''); setMsg('');
    try {
      const r = await fin.payOnline(v._id);
      if (r.checkoutUrl) { window.location.href = r.checkoutUrl; return; }
      setMsg(`Paid ${fin.rs(r.payment.amount)} — receipt ${r.payment.receiptNo}${r.demo ? ' (demo payment, no money moved)' : ''}.`);
      load();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(null); }
  }

  return (
    <AppShell kicker="Student" title="Fee records" subtitle="Your fee vouchers, dues and payments." links={[{ to: '/student/fees', label: 'Fee records', icon: <Wallet className="w-4 h-4" /> }]}>
      <ErrorState message={err} />
      {msg && <p className="feham-card p-3 mb-4 text-sm text-emerald-800 bg-emerald-50">{msg}</p>}
      {!data ? <LoadingState /> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
            <div className="feham-stat"><p className={`feham-stat-value ${data.totals.outstanding ? 'text-red-700' : ''}`}>{fin.rs(data.totals.outstanding)}</p><p className="feham-stat-label">Outstanding</p></div>
            <div className="feham-stat"><p className="feham-stat-value">{fin.rs(data.totals.paid)}</p><p className="feham-stat-label">Paid</p></div>
            <div className="feham-stat"><p className="feham-stat-value">{fin.rs(data.totals.billed)}</p><p className="feham-stat-label">Billed</p></div>
            <div className="feham-stat"><p className={`feham-stat-value ${data.totals.overdue ? 'text-red-700' : ''}`}>{data.totals.overdue}</p><p className="feham-stat-label">Overdue vouchers</p></div>
          </div>
          {data.totals.overdue > 0 && (
            <p className="feham-alert feham-alert-error mb-4 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> You have overdue fees. A late fine is added every day until they are paid.</p>
          )}
          <h3 className="font-display font-bold text-lg text-gray-700 mb-2">Vouchers</h3>
          {data.vouchers.length === 0 ? <EmptyState title="No fee vouchers yet" /> : (
            <div className="space-y-3 mb-8">
              {data.vouchers.map((v) => (
                <div key={v._id} className="feham-card p-4">
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <p className="font-medium text-gray-800">{v.title}</p>
                      <p className="text-xs text-gray-500">{v.voucherNo} · issued {fmtDate(v.issueDate)} · due {fmtDate(v.dueDate)}</p>
                      <p className="text-xs text-gray-500 mt-1">{v.items.map((i) => `${i.head} ${fin.rs(i.amount)}`).join(' · ')}{v.discount ? ` · discount −${fin.rs(v.discount)}` : ''}{v.fine ? ` · late fine ${fin.rs(v.fine)}` : ''}</p>
                    </div>
                    <div className="text-right">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${fin.STATUS_STYLE[v.displayStatus] || ''}`}>{v.displayStatus}</span>
                      <p className="text-lg font-bold text-[#1e2f4d] mt-1">{fin.rs(v.outstanding)}</p>
                      <p className="text-xs text-gray-500">of {fin.rs(v.payable)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" className="border px-3 py-1.5 rounded text-sm inline-flex items-center gap-1" onClick={() => fin.myVoucherPdf(v._id, v.voucherNo).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> Voucher PDF</button>
                    {v.outstanding > 0 && v.status !== 'Cancelled' && data.onlinePayments !== 'off' && (
                      <button type="button" className="feham-btn text-sm px-3 py-1.5" disabled={busy === v._id} onClick={() => pay(v)}><CreditCard className="w-4 h-4" /> {busy === v._id ? 'Paying…' : 'Pay online'}</button>
                    )}
                  </div>
                </div>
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
                    <tr key={p._id} className="border-b"><td className="py-2">{fmtDate(p.paidAt)}</td><td>{p.receiptNo}</td><td>{p.voucherNo}<div className="text-xs text-gray-400">{p.voucherTitle}</div></td><td>{p.method}</td><td className="text-right font-semibold">{fin.rs(p.amount)}</td></tr>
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
