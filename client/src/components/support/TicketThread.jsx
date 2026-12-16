/** One support ticket with its conversation; used by the requester and by the IT office (staffView). */
import { useCallback, useEffect, useState } from 'react';
import { ErrorState, LoadingState } from '../ui';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';

export default function TicketThread({ id, staffView = false, staff = [], onChanged }) {
  const [tk, setTk] = useState(null);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => ums.ticket(id).then((d) => setTk(d.item)).catch((e) => setErr(friendlyError(e))), [id]);
  useEffect(() => { load(); }, [load]);
  const done = () => { load(); onChanged?.(); };

  async function send(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await ums.commentTicket(id, { body, internal: staffView && internal }); setBody(''); setInternal(false); done(); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  const patch = (b) => ums.updateTicket(id, b).then(done).catch((e) => setErr(friendlyError(e)));

  if (!tk) return err ? <ErrorState message={err} /> : <LoadingState />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center text-xs text-gray-500">
        <span className={`font-semibold px-2 py-0.5 rounded-full ${ums.TICKET_STATUS_STYLE[tk.status]}`}>{ums.spaced(tk.status)}</span>
        <span>{tk.ticketNo} · {tk.category} · {tk.priority} priority · opened {ums.day(tk.createdAt)} by {tk.userId?.name}{tk.assignedTo ? ` · with ${tk.assignedTo.name}` : ''}</span>
      </div>
      <p className="text-sm whitespace-pre-wrap text-gray-800">{tk.description}</p>
      {staffView && (
        <div className="flex flex-wrap gap-2">
          <select className="feham-field max-w-[10rem]" value={tk.status} onChange={(e) => patch({ status: e.target.value })} aria-label="Status">{['Open', 'InProgress', 'Resolved', 'Closed'].map((s) => <option key={s} value={s}>{ums.spaced(s)}</option>)}</select>
          <select className="feham-field max-w-[10rem]" value={tk.priority} onChange={(e) => patch({ priority: e.target.value })} aria-label="Priority">{['Low', 'Normal', 'High', 'Urgent'].map((s) => <option key={s}>{s}</option>)}</select>
          <select className="feham-field max-w-[14rem]" value={tk.assignedTo?._id || ''} onChange={(e) => patch({ assignedTo: e.target.value || null })} aria-label="Assigned to"><option value="">Unassigned</option>{staff.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</select>
        </div>
      )}
      <ul className="space-y-2">
        {tk.comments.map((c) => (
          <li key={c._id} className={`rounded-lg p-3 text-sm ${c.internal ? 'bg-amber-50 border border-amber-200' : c.byRole === 'Admin' ? 'bg-teal-50' : 'bg-gray-50'}`}>
            <p className="text-xs text-gray-500">{c.byName}{c.byRole === 'Admin' ? ' (IT)' : ''} · {new Date(c.at).toLocaleString()}{c.internal ? ' · internal note' : ''}</p>
            <p className="whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
      <ErrorState message={err} />
      {tk.status !== 'Closed' ? (
        <form onSubmit={send} className="space-y-2">
          <textarea className="feham-field" rows={3} required maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={staffView ? 'Reply to the requester, or add an internal note' : 'Add details or reply to IT'} aria-label="Reply" />
          <div className="flex flex-wrap justify-between gap-2">
            {staffView ? <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (hidden from the requester)</label> : <span />}
            <div className="flex gap-2">
              {!staffView && <button type="button" className="tdash-btn-ghost" onClick={() => patch({ status: 'Closed' })}>Close ticket</button>}
              <button type="submit" className="feham-btn" disabled={busy}>Send</button>
            </div>
          </div>
        </form>
      ) : <p className="text-sm text-gray-500">This ticket is closed.</p>}
    </div>
  );
}
