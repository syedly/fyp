/** IT support for everyone: open a ticket, follow your tickets. */
import { useCallback, useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import RoleLayout from '../../components/comm/RoleLayout';
import TicketThread from '../../components/support/TicketThread';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';

export default function SupportPage() {
  const [items, setItems] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ category: 'LMS / Feham', priority: 'Normal', subject: '', description: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => ums.myTickets().then((d) => setItems(d.items)).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function create(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { const r = await ums.createTicket(f); setAdding(false); setF({ category: 'LMS / Feham', priority: 'Normal', subject: '', description: '' }); await load(); setOpenId(r.item._id); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  return (
    <RoleLayout title="IT support" subtitle="Report a problem with your account, Wi-Fi, Feham or university computers." actions={!adding && <button type="button" className="feham-btn" onClick={() => setAdding(true)}><LifeBuoy className="w-4 h-4" /> New ticket</button>}>
      <ErrorState message={err} />
      {adding && (
        <form onSubmit={create} className="tdash-card space-y-2 mb-4">
          <div className="grid sm:grid-cols-2 gap-2">
            <select className="feham-field" value={f.category} onChange={set('category')} aria-label="Category">{ums.TICKET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
            <select className="feham-field" value={f.priority} onChange={set('priority')} aria-label="Priority">{['Low', 'Normal', 'High', 'Urgent'].map((c) => <option key={c}>{c}</option>)}</select>
          </div>
          <input className="feham-field" required maxLength={200} placeholder="Subject" value={f.subject} onChange={set('subject')} />
          <textarea className="feham-field" required rows={4} maxLength={5000} placeholder="What happened? Include any error message." value={f.description} onChange={set('description')} />
          <div className="flex justify-end gap-2"><button type="button" className="tdash-btn-ghost" onClick={() => setAdding(false)}>Cancel</button><button type="submit" className="feham-btn" disabled={busy}>Submit</button></div>
        </form>
      )}
      <div className="grid md:grid-cols-[18rem_1fr] gap-4">
        <div className="tdash-card p-0 overflow-hidden">
          {!items ? <LoadingState /> : items.length === 0 ? <div className="p-4"><EmptyState title="No tickets yet" /></div> : (
            <ul className="divide-y">
              {items.map((t) => (
                <li key={t._id}><button type="button" onClick={() => setOpenId(t._id)} className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${openId === t._id ? 'bg-teal-50' : ''}`}>
                  <p className="text-sm font-medium text-gray-800 truncate">{t.subject}</p>
                  <p className="text-xs text-gray-500">{t.ticketNo} · <span className={`px-1.5 rounded ${ums.TICKET_STATUS_STYLE[t.status]}`}>{ums.spaced(t.status)}</span></p>
                </button></li>
              ))}
            </ul>
          )}
        </div>
        <div className="tdash-card">{openId ? <TicketThread id={openId} onChanged={load} /> : <EmptyState title="Choose a ticket" />}</div>
      </div>
    </RoleLayout>
  );
}
