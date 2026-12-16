/** Admission office: applications → review → approve (creates the student and enrolls them) or reject. */
import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, KeyRound } from 'lucide-react';
import { AcademicShell, DataTable, Field, FormActions, FormGrid, Modal, PageHead, PrimaryAdd, Toast, useFlash } from '../../components/admin/AcademicUI';
import { ErrorState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';
import { listPrograms } from '../../lib/academicStore';

const STATUSES = ['Submitted', 'UnderReview', 'Approved', 'Rejected'];
const Pill = ({ s }) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${ums.ADMISSION_STATUS_STYLE[s]}`}>{ums.spaced(s)}</span>;

function NewApplication({ programs, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', programId: '', previousQualification: '', marksPercent: '' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try {
      const b = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
      if (b.marksPercent) b.marksPercent = Number(b.marksPercent);
      await ums.createAdmission(b); onSaved('Application added');
    } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title="Add an application" subtitle="For walk-in applicants." onClose={onClose}>
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Full name" required><input className="feham-field" required value={f.name} onChange={set('name')} /></Field>
          <Field label="Email" required><input type="email" className="feham-field" required value={f.email} onChange={set('email')} /></Field>
          <Field label="Program" required><select className="feham-field" required value={f.programId} onChange={set('programId')}><option value="">Choose…</option>{programs.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></Field>
          <Field label="Phone"><input className="feham-field" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Last qualification"><input className="feham-field" value={f.previousQualification} onChange={set('previousQualification')} /></Field>
          <Field label="Marks %"><input type="number" min="0" max="100" className="feham-field" value={f.marksPercent} onChange={set('marksPercent')} /></Field>
        </FormGrid>
        <ErrorState message={err} />
        <FormActions onCancel={onClose} saving={saving} submitLabel="Add" />
      </form>
    </Modal>
  );
}

function Review({ app, canCreate, onClose, onSaved }) {
  const [sections, setSections] = useState(null);
  const [sectionId, setSectionId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const open = !['Approved', 'Rejected'].includes(app.status);
  useEffect(() => { if (open) ums.admissionSections(app._id).then((d) => setSections(d.sections)).catch((e) => setErr(friendlyError(e))); }, [app._id, open]);
  async function act(fn, msg) {
    setBusy(true); setErr('');
    try { const r = await fn(); if (r?.temporaryPassword) setResult(r); else onSaved(msg); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  if (result) {
    return (
      <Modal title="Student account created" onClose={() => onSaved('Application approved')}>
        <div className="space-y-2 text-sm">
          <p><strong>{result.student.name}</strong> ({result.student.email}) was enrolled in {result.enrolledOfferings} course offering(s).</p>
          <p className="p-3 rounded bg-amber-50 text-amber-900"><KeyRound className="w-4 h-4 inline" /> One-time password: <code className="font-bold">{result.temporaryPassword}</code><br />Give it to the student; it is shown only once and must be changed at first login.</p>
          <div className="flex justify-end"><button type="button" className="tdash-btn-primary" onClick={() => onSaved('Application approved')}>Done</button></div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={app.name} subtitle={`${app.applicationNo} · ${app.programId?.name} · applied ${ums.day(app.createdAt)} (${app.source})`} onClose={onClose} wide>
      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm mb-4">
        {[['Email', app.email], ['Phone', app.phone], ['CNIC', app.cnic], ['Date of birth', ums.day(app.dateOfBirth)], ['Gender', app.gender], ['Qualification', app.previousQualification], ['Marks', app.marksPercent != null ? `${app.marksPercent}%` : ''], ['Address', app.address], ['Status', ums.spaced(app.status)], ['Remarks', app.remarks]].filter(([, v]) => v && v !== '—').map(([k, v]) => (
          <div key={k} className="flex gap-2"><dt className="text-gray-500 w-28 shrink-0">{k}</dt><dd className="text-gray-800">{v}</dd></div>
        ))}
        {app.studentUserId && <div className="flex gap-2"><dt className="text-gray-500 w-28">Student</dt><dd>{app.studentUserId.email} · {app.sectionId?.name} · {app.enrolledOfferings} offering(s)</dd></div>}
      </dl>
      <ErrorState message={err} />
      {open && (
        <div className="space-y-3">
          <textarea className="feham-field" rows={2} maxLength={2000} placeholder="Remarks (required to reject)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          {canCreate && (
            <div className="flex flex-wrap gap-2 items-center">
              <select className="feham-field max-w-sm" value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label="Class section">
                <option value="">{sections ? 'Choose the class section to join' : 'Loading sections…'}</option>
                {(sections || []).map((s) => <option key={s._id} value={s._id}>{s.name} · {s.semester || ''} · {s.offerings} offering(s)</option>)}
              </select>
              <button type="button" className="tdash-btn-primary" disabled={busy || !sectionId} onClick={() => act(() => ums.approveAdmission(app._id, { sectionId, remarks }))}>Approve & create student</button>
            </div>
          )}
          <div className="flex gap-2 justify-end">
            {app.status === 'Submitted' && <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => act(() => ums.updateAdmission(app._id, { status: 'UnderReview', remarks: remarks || undefined }), 'Marked under review')}>Mark under review</button>}
            <button type="button" className="tdash-btn-ghost text-red-700" disabled={busy || !remarks.trim()} onClick={() => act(() => ums.updateAdmission(app._id, { status: 'Rejected', remarks }), 'Application rejected')}>Reject</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function AdminAdmissionsPage() {
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [filters, setFilters] = useState({ status: '', programId: '', q: '' });
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const { toast, flash } = useFlash();
  const load = useCallback(() => ums.admissions(filters).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(friendlyError(e))), [filters]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  // Program names: the academic list when allowed, else the public admission list.
  useEffect(() => { listPrograms().then((d) => setPrograms(d.items || [])).catch(() => ums.admissionPublic().then((d) => setPrograms(d.programs)).catch(() => {})); }, []);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const canReview = can('admission.applications.review');

  const columns = [
    { key: 'applicationNo', label: 'No.' },
    { key: 'name', label: 'Applicant', render: (a) => <span>{a.name}<span className="block text-xs text-gray-500">{a.email}</span></span> },
    { key: 'program', label: 'Program', render: (a) => a.programId?.code || a.programId?.name },
    { key: 'marks', label: 'Marks', render: (a) => (a.marksPercent != null ? `${a.marksPercent}%` : '—') },
    { key: 'createdAt', label: 'Applied', render: (a) => ums.day(a.createdAt) },
    { key: 'status', label: 'Status', render: (a) => <Pill s={a.status} /> },
    { key: 'open', label: '', render: (a) => <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setOpen(a)}>Open</button> },
  ];

  return (
    <AcademicShell>
      <PageHead
        title="Admissions"
        subtitle="Online and walk-in applications. Approving creates the student account and enrolls them in their section's courses."
        actions={<>
          <a href="/apply" target="_blank" rel="noreferrer" className="tdash-btn-ghost"><ExternalLink className="w-4 h-4" /> Public form</a>
          <button type="button" className="tdash-btn-ghost" onClick={() => ums.exportAdmissions({ status: filters.status }).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> CSV</button>
          {canReview && <PrimaryAdd label="Add application" onClick={() => setAdding(true)} />}
        </>}
      />
      <Toast message={toast} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {STATUSES.map((s) => (
          <button key={s} type="button" className="tdash-card text-left" onClick={() => setFilters((f) => ({ ...f, status: f.status === s ? '' : s }))}>
            <p className="text-xs text-gray-500">{ums.spaced(s)}</p><p className="text-2xl font-bold">{data?.counts?.[s] || 0}</p>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        <input className="feham-field max-w-xs" placeholder="Search name, email, number" value={filters.q} onChange={set('q')} />
        <select className="feham-field max-w-[12rem]" value={filters.status} onChange={set('status')} aria-label="Status"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{ums.spaced(s)}</option>)}</select>
        <select className="feham-field max-w-[14rem]" value={filters.programId} onChange={set('programId')} aria-label="Program"><option value="">All programs</option>{programs.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
      </div>
      <ErrorState message={err} onRetry={load} />
      <DataTable columns={columns} rows={data?.items} loading={!data && !err} />
      {adding && <NewApplication programs={programs} onClose={() => setAdding(false)} onSaved={(m) => { setAdding(false); flash(m); load(); }} />}
      {open && <Review app={open} canCreate={canReview && can('admission.students.create')} onClose={() => setOpen(null)} onSaved={(m) => { setOpen(null); flash(m); load(); }} />}
    </AcademicShell>
  );
}
