/**
 * Applications routed to the admin's office (all offices for the Student Affairs desk and the Super Admin).
 * Review: mark in review, approve or reject with remarks, or forward to another office.
 */
import { useCallback, useEffect, useState } from 'react';
import { Download, Paperclip } from 'lucide-react';
import { AcademicShell, DataTable, FormActions, Modal, PageHead, Toast, useFlash } from '../../components/admin/AcademicUI';
import { ErrorState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as comm from '../../lib/commStore';

function Review({ app, onClose, onSaved }) {
  const [action, setAction] = useState(app.status === 'Submitted' ? 'InReview' : 'Approved');
  const [remarks, setRemarks] = useState('');
  const [office, setOffice] = useState(() => comm.OFFICES.find((o) => o !== app.office));
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const closed = ['Approved', 'Rejected', 'Withdrawn'].includes(app.status);
  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try {
      await comm.decideApplication(app._id, action === 'Forward' ? { office, remarks } : { status: action, remarks });
      onSaved(action === 'Forward' ? `Forwarded to ${office}` : `Marked ${comm.statusLabel(action).toLowerCase()}`);
    } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title={app.subject} subtitle={`${app.applicationNo} · ${app.type}${app.certificateType ? ` (${app.certificateType})` : ''} · ${app.studentId?.name} (${app.studentId?.email})`} onClose={onClose} wide>
      <div className="text-sm text-gray-700 space-y-2 mb-4">
        {app.type === 'Leave' && <p><strong>Dates:</strong> {new Date(app.fromDate).toLocaleDateString()} – {new Date(app.toDate).toLocaleDateString()}{app.leaveType ? ` · ${app.leaveType}` : ''}</p>}
        {app.leaveReason && <p><strong>Reason:</strong> {app.leaveReason}</p>}
        {app.letter?.registrationNo && <p className="text-xs text-gray-600">{[app.letter.registrationNo, app.letter.program, app.letter.department, app.letter.semester, app.letter.section && `Section ${app.letter.section}`].filter(Boolean).join(' · ')}</p>}
        {app.type === 'Leave' && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="leave-chip" onClick={() => comm.downloadLeavePdf(app._id, app.applicationNo).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> Leave letter (PDF)</button>
            {(app.attachments || []).map((f) => (
              <button key={f.index} type="button" className="leave-chip" title={`${Math.max(1, Math.round(f.size / 1024))} KB`} onClick={() => comm.downloadAttachment(app._id, f.index, f.originalName).catch((e) => setErr(friendlyError(e)))}>
                <Paperclip className="w-4 h-4" /> <span className="truncate max-w-[14rem]">{f.originalName}</span>
              </button>
            ))}
            {closed && <ErrorState message={err} />}
          </div>
        )}
        {app.type === 'Leave' && (app.leaveImpact?.appliedAt
          ? <p className="text-xs text-gray-600">Attendance: {app.leaveImpact.classes} class register(s) and {app.leaveImpact.makeups} makeup class(es) marked Approved Leave; {app.leaveImpact.teachers} teacher(s) notified.</p>
          : app.status !== 'Approved' && <p className="text-xs text-gray-500">Approving marks the student Approved Leave in every class in these dates.</p>)}
        <p className="whitespace-pre-wrap">{app.details}</p>
        <ol className="text-xs text-gray-500 border-l-2 border-gray-200 pl-3 space-y-1">
          {app.history.map((h, i) => <li key={i}>{comm.statusLabel(h.status)}{h.status === 'Forwarded' ? ` to ${h.office}` : ''} · {h.byName} · {comm.when(h.at)}{h.remarks ? ` — ${h.remarks}` : ''}</li>)}
        </ol>
      </div>
      {closed ? <p className="text-sm text-gray-500">This application is {comm.statusLabel(app.status).toLowerCase()}{app.remarks ? `: ${app.remarks}` : ''}.</p> : (
        <form onSubmit={save} className="space-y-3">
          <div className="flex flex-wrap gap-3 text-sm">
            {[['InReview', 'In review'], ['Approved', 'Approve'], ['Rejected', 'Reject'], ['Forward', 'Forward']].filter(([k]) => k !== 'InReview' || app.status === 'Submitted').map(([k, l]) => (
              <label key={k} className="flex items-center gap-1"><input type="radio" name="action" checked={action === k} onChange={() => setAction(k)} /> {l}</label>
            ))}
          </div>
          {action === 'Forward' && (
            <select className="feham-field" value={office} onChange={(e) => setOffice(e.target.value)} aria-label="Office">
              {comm.OFFICES.filter((o) => o !== app.office).map((o) => <option key={o}>{o}</option>)}
            </select>
          )}
          <textarea className="feham-field" rows={3} maxLength={2000} placeholder={action === 'Rejected' ? 'Reason (required)' : 'Remarks for the student (optional)'} required={action === 'Rejected'} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          <ErrorState message={err} />
          <FormActions onCancel={onClose} saving={saving} submitLabel="Save" />
        </form>
      )}
    </Modal>
  );
}

export default function AdminApplicationsPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [filters, setFilters] = useState({ status: '', type: '', office: '' });
  const [open, setOpen] = useState(null);
  const { toast, flash } = useFlash();
  const load = useCallback(() => comm.officeApplications(filters).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(friendlyError(e))), [filters]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  const columns = [
    { key: 'applicationNo', label: 'No.' },
    { key: 'student', label: 'Student', render: (a) => <span>{a.studentId?.name}<span className="block text-xs text-gray-500">{a.studentId?.email}</span></span> },
    { key: 'type', label: 'Type', render: (a) => <span>{a.type}{a.certificateType ? ` (${a.certificateType})` : ''}{a.leaveType ? <span className="block text-xs text-gray-500">{a.leaveType}{a.attachments?.length ? ` · ${a.attachments.length} file(s)` : ''}</span> : null}</span> },
    { key: 'subject', label: 'Subject' },
    { key: 'office', label: 'Office' },
    { key: 'createdAt', label: 'Submitted', render: (a) => comm.when(a.createdAt) },
    { key: 'status', label: 'Status', render: (a) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${comm.APP_STATUS_STYLE[a.status]}`}>{comm.statusLabel(a.status)}</span> },
    { key: 'open', label: '', render: (a) => <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setOpen(a)}>Open</button> },
  ];

  return (
    <AcademicShell>
      <PageHead title="Student applications" subtitle={data ? `Offices: ${data.offices.join(', ')}` : 'Leave, complaints, certificates and requests routed to your office.'} />
      <Toast message={toast} />
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {['Submitted', 'InReview', 'Approved', 'Rejected'].map((s) => (
            <button key={s} type="button" className="tdash-card text-left" onClick={() => setFilters((f) => ({ ...f, status: f.status === s ? '' : s }))}>
              <p className="text-xs text-gray-500">{comm.statusLabel(s)}</p><p className="text-2xl font-bold">{data.counts?.[s] || 0}</p>
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-4">
        <select className="feham-field max-w-[12rem]" value={filters.status} onChange={set('status')} aria-label="Status"><option value="">All statuses</option>{Object.keys(comm.APP_STATUS_STYLE).map((s) => <option key={s} value={s}>{comm.statusLabel(s)}</option>)}</select>
        <select className="feham-field max-w-[12rem]" value={filters.type} onChange={set('type')} aria-label="Type"><option value="">All types</option>{['Leave', 'Complaint', 'Certificate', 'General'].map((s) => <option key={s}>{s}</option>)}</select>
        {data?.offices?.length > 1 && <select className="feham-field max-w-[12rem]" value={filters.office} onChange={set('office')} aria-label="Office"><option value="">All offices</option>{data.offices.map((s) => <option key={s}>{s}</option>)}</select>}
      </div>
      <ErrorState message={err} onRetry={load} />
      <DataTable columns={columns} rows={data?.applications} loading={!data && !err} />
      {open && <Review app={open} onClose={() => setOpen(null)} onSaved={(m) => { setOpen(null); flash(m); load(); }} />}
    </AcademicShell>
  );
}
