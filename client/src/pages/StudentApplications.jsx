/** Student applications: leave, complaint, certificate or general request, routed to the right office. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilePlus2, FileSignature, Inbox, Megaphone, MessageSquare } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as comm from '../lib/commStore';
import { LEAVE_TYPES } from '../lib/attendanceStore';

const TYPES = {
  Leave: 'Leave from classes (goes to Student Affairs)',
  Complaint: 'A complaint to an office of your choice',
  Certificate: 'A certificate or letter (transcript and degree go to Examination)',
  General: 'Any other request',
};
const CERTS = ['Enrollment', 'Character', 'Transcript', 'Degree', 'Other'];

function NewApplication({ onDone, onCancel }) {
  const [f, setF] = useState({ type: 'Leave', leaveType: 'Sick', subject: '', details: '', fromDate: '', toDate: '', certificateType: 'Enrollment', office: 'Student Affairs' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const sending = useRef(false); // set at once, so a second press in the same instant cannot submit twice
  async function submit(e) {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setSaving(true); setErr('');
    const b = { type: f.type, subject: f.subject, details: f.details };
    if (f.type === 'Leave') Object.assign(b, { fromDate: f.fromDate, toDate: f.toDate, leaveType: f.leaveType });
    if (f.type === 'Certificate') b.certificateType = f.certificateType;
    if (f.type === 'Complaint' || f.type === 'General') b.office = f.office;
    try { const r = await comm.submitApplication(b); onDone(r.application); } catch (e2) { setErr(friendlyError(e2)); } finally { sending.current = false; setSaving(false); }
  }
  return (
    <form onSubmit={submit} className="feham-card p-5 mb-6 space-y-3">
      <h3 className="font-display font-bold text-lg text-[#1e2f4d]">New application</h3>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-sm">Type
          <select className="feham-field mt-1" value={f.type} onChange={set('type')}>{Object.keys(TYPES).map((t) => <option key={t}>{t}</option>)}</select>
          <span className="text-xs text-gray-500">{TYPES[f.type]}</span>
        </label>
        {f.type === 'Leave' && (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm col-span-2">Leave type<select className="feham-field mt-1" value={f.leaveType} onChange={set('leaveType')}>{LEAVE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
              <span className="text-xs text-gray-500">When approved, every class in these dates is marked Approved Leave and your teachers see the reason.</span></label>
            <label className="text-sm">From<input type="date" required className="feham-field mt-1" value={f.fromDate} onChange={set('fromDate')} /></label>
            <label className="text-sm">To<input type="date" required min={f.fromDate} className="feham-field mt-1" value={f.toDate} onChange={set('toDate')} /></label>
          </div>
        )}
        {f.type === 'Certificate' && (
          <label className="text-sm">Certificate<select className="feham-field mt-1" value={f.certificateType} onChange={set('certificateType')}>{CERTS.map((c) => <option key={c}>{c}</option>)}</select></label>
        )}
        {(f.type === 'Complaint' || f.type === 'General') && (
          <label className="text-sm">Send to office<select className="feham-field mt-1" value={f.office} onChange={set('office')}>{comm.OFFICES.map((o) => <option key={o}>{o}</option>)}</select></label>
        )}
      </div>
      <label className="text-sm block">Subject<input className="feham-field mt-1" required maxLength={200} value={f.subject} onChange={set('subject')} /></label>
      <label className="text-sm block">Details<textarea className="feham-field mt-1" required rows={5} maxLength={5000} value={f.details} onChange={set('details')} /></label>
      <ErrorState message={err} />
      <div className="flex justify-end gap-2">
        <button type="button" className="border px-4 py-2 rounded text-sm" onClick={onCancel}>Cancel</button>
        <button type="submit" className="feham-btn" disabled={saving}>{saving ? 'Submitting…' : 'Submit application'}</button>
      </div>
    </form>
  );
}

export default function StudentApplicationsPage() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => comm.myApplications().then((d) => setItems(d.applications)).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);

  async function withdraw(a) {
    if (!window.confirm(`Withdraw ${a.applicationNo}?`)) return;
    try { await comm.withdrawApplication(a._id); load(); } catch (e) { setErr(friendlyError(e)); }
  }

  return (
    <AppShell
      kicker="Student"
      title="Applications"
      subtitle="Leave, complaints, certificates and other requests. Each goes to the right office; you are notified when it is decided."
      links={[
        { to: '/announcements', label: 'Announcements', icon: <Megaphone className="w-4 h-4" /> },
        { to: '/messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
        { to: '/student/applications', label: 'Applications', icon: <Inbox className="w-4 h-4" /> },
      ]}
      actions={!adding && <button type="button" className="feham-btn" onClick={() => setAdding(true)}><FilePlus2 className="w-4 h-4" /> New application</button>}
    >
      <p className="feham-card p-3 mb-4 text-sm text-gray-700 flex items-start gap-2"><FileSignature className="w-4 h-4 mt-0.5 shrink-0 text-[#0f766e]" /> <span>Applying for leave? Use the <Link className="underline font-medium text-[#0f766e]" to="/student/leave">Leave Application</Link> page to write the letter from a template, attach a medical certificate and download it as a PDF.</span></p>
      {msg && <p className="feham-card p-3 mb-4 text-sm text-emerald-800 bg-emerald-50">{msg}</p>}
      {adding && <NewApplication onCancel={() => setAdding(false)} onDone={(a) => { setAdding(false); setMsg(`${a.applicationNo} submitted to the ${a.office} office.`); load(); }} />}
      <ErrorState message={err} onRetry={load} />
      {!items ? <LoadingState /> : items.length === 0 ? <EmptyState title="No applications yet" /> : (
        <div className="space-y-3">
          {items.map((a) => (
            <details key={a._id} className="feham-card p-4">
              <summary className="cursor-pointer list-none flex flex-wrap justify-between gap-2">
                <span>
                  <span className="font-medium text-gray-800">{a.subject}</span>
                  <span className="block text-xs text-gray-500">{a.applicationNo} · {a.type}{a.certificateType ? ` (${a.certificateType})` : ''} · {a.office} office · {comm.when(a.createdAt)}</span>
                </span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full h-fit ${comm.APP_STATUS_STYLE[a.status]}`}>{comm.statusLabel(a.status)}</span>
              </summary>
              <div className="mt-3 text-sm text-gray-700 space-y-2">
                {a.type === 'Leave' && <p><strong>Dates:</strong> {new Date(a.fromDate).toLocaleDateString()} – {new Date(a.toDate).toLocaleDateString()}{a.leaveType ? ` · ${a.leaveType}` : ''}</p>}
                {a.leaveImpact?.appliedAt && <p className="text-xs text-gray-600">Attendance updated: {a.leaveImpact.classes} class(es) and {a.leaveImpact.makeups} makeup class(es) marked Approved Leave.</p>}
                <p className="whitespace-pre-wrap">{a.details}</p>
                {a.remarks && <p className="p-2 rounded bg-gray-50"><strong>Office remarks:</strong> {a.remarks}</p>}
                <ol className="text-xs text-gray-500 border-l-2 border-gray-200 pl-3 space-y-1">
                  {a.history.map((h, i) => <li key={i}>{comm.statusLabel(h.status)}{h.status === 'Forwarded' ? ` to ${h.office}` : ''} · {h.byName} · {comm.when(h.at)}{h.remarks ? ` — ${h.remarks}` : ''}</li>)}
                </ol>
                {a.status === 'Submitted' && <button type="button" className="text-red-700 text-xs underline" onClick={() => withdraw(a)}>Withdraw</button>}
              </div>
            </details>
          ))}
        </div>
      )}
    </AppShell>
  );
}
