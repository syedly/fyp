/** Admission office: applications → approve or reject (emailed) → the applicant visits → details, documents and the student account. */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BadgeCheck, ExternalLink, KeyRound, Mail, MailWarning, Phone, Send } from 'lucide-react';
import { AcademicShell, DataTable, Field, FormActions, FormGrid, Modal, PageHead, PrimaryAdd, Toast, useFlash } from '../../components/admin/AcademicUI';
import { CopyButton, ErrorState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';
import { listPrograms } from '../../lib/academicStore';
import ExportButtons from '../../components/ExportButtons';

const STATUSES = ['Submitted', 'UnderReview', 'Accepted', 'Approved', 'Rejected'];
const EMAIL_KINDS = { Submitted: 'Application received', UnderReview: 'Under review', Rejected: 'Not approved (with reason)', Accepted: 'Approved, please visit the department', Approved: 'Admission complete, with login details', Message: 'Message from the office' };
// Starting texts the office can change before sending.
const READY_TEXTS = [
  { label: 'Documents needed', subject: 'Documents needed for your application', message: 'Please send us clear copies of these documents so that we can continue with your application:\n\n- CNIC or B-Form\n- Matric and Intermediate result cards\n- One passport size photo' },
  { label: 'Visit or interview', subject: 'Please visit the Admission office', message: 'Please visit the Admission office on [day and date] at [time] about your application. Bring your original documents with you.' },
  { label: 'Correct your details', subject: 'Please check your application details', message: 'Some details on your application need to be corrected:\n\n[write what is wrong]\n\nPlease send us the correct details.' },
];
/** A new message in the office's own Gmail, already addressed. Never put a password in it: it becomes a web address. */
const gmailLink = (to, subject, body) => `https://mail.google.com/mail/?${new URLSearchParams({ view: 'cm', fs: '1', to, su: subject, body })}`;
const emailNote = (r) => (r?.emailSent === true ? ' · applicant emailed' : r?.emailSent === false ? ' · email not sent' : '');
const Pill = ({ s }) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${ums.ADMISSION_STATUS_STYLE[s]}`}>{ums.ADMISSION_LABEL[s] || s}</span>;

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
      const r = await ums.createAdmission(b); onSaved(`Application added${emailNote(r)}`);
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

function EmailApplicant({ app, emailOn, onSent }) {
  const [f, setF] = useState({ subject: '', message: '' });
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setNote(''); };
  const ready = f.subject.trim().length >= 3 && f.message.trim().length >= 5;
  async function send(e) {
    e.preventDefault();
    if (!emailOn) {
      window.open(gmailLink(app.email, `${f.subject.trim()} - ${app.applicationNo}`, `Dear ${app.name},\n\n${f.message.trim()}\n\nAdmission Office`), '_blank', 'noopener');
      setNote('Gmail opened in a new tab with your message. Press Send there.');
      return;
    }
    setBusy(true); setErr('');
    try { const r = await ums.emailApplicant(app._id, f); setF({ subject: '', message: '' }); setNote(`Email sent to ${app.email}.`); onSent(r.item); }
    catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  return (
    <details className="mb-4 border border-slate-200 rounded-lg">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-gray-800"><Mail className="w-4 h-4 inline mr-1.5" aria-hidden="true" />Write an email to the applicant</summary>
      <form onSubmit={send} className="p-3 pt-1 space-y-2">
        <p className="text-xs text-gray-600 break-words">To: <strong>{app.email}</strong>{!emailOn && '. This server has no email service yet, so your message opens in your own Gmail.'}</p>
        <div className="flex flex-wrap gap-2">
          {READY_TEXTS.map((r) => <button key={r.label} type="button" className="tdash-btn-ghost text-xs" onClick={() => { setF({ subject: r.subject, message: r.message }); setNote(''); }}>{r.label}</button>)}
        </div>
        <input className="feham-field" required minLength={3} maxLength={120} placeholder="Subject" aria-label="Email subject" value={f.subject} onChange={set('subject')} />
        <textarea className="feham-field" required minLength={5} maxLength={4000} rows={6} placeholder="Your message. The name and application number are added for you." aria-label="Email message" value={f.message} onChange={set('message')} />
        <ErrorState message={err} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {note && <p className="text-sm text-emerald-800 mr-auto" role="status">{note}</p>}
          <button type="submit" className="tdash-btn-primary" disabled={busy || !ready}><Send className="w-4 h-4" aria-hidden="true" /> {busy ? 'Sending…' : emailOn ? 'Send email' : 'Open in Gmail'}</button>
        </div>
      </form>
    </details>
  );
}

/** Approve: the day and time of the visit and what to bring; all of it goes into the approval email. */
const visitDay = (d, time) => (d ? new Date(`${d}T${time || '00:00'}`).toLocaleString(undefined, { dateStyle: 'full', ...(time ? { timeStyle: 'short' } : {}) }) : '');
function VisitFields({ value: v, onChange }) {
  const set = (k) => (e) => onChange({ ...v, [k]: e.target.value });
  const toggle = (d) => (e) => onChange({ ...v, requiredDocuments: ums.ADMISSION_DOCUMENTS.filter((x) => (x === d ? e.target.checked : v.requiredDocuments.includes(x))) });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  return (
    <div className="space-y-3">
      <FormGrid>
        <Field label="Come to the Admission office on"><input type="date" className="feham-field" min={today} value={v.visitDate} onChange={set('visitDate')} /></Field>
        <Field label="Time"><input type="time" className="feham-field" value={v.visitTime} onChange={set('visitTime')} /></Field>
      </FormGrid>
      <fieldset>
        <legend className="text-sm font-medium text-gray-700">Required documents</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1 text-sm">
          {ums.ADMISSION_DOCUMENTS.map((d) => <label key={d} className="inline-flex items-center gap-2 py-1.5"><input type="checkbox" checked={v.requiredDocuments.includes(d)} onChange={toggle(d)} /> {d}</label>)}
        </div>
      </fieldset>
      <input className="feham-field" maxLength={200} aria-label="Other document" placeholder="Other document, e.g. character certificate" value={v.otherDocuments} onChange={set('otherDocuments')} />
    </div>
  );
}

/** The applicant is at the Admission department: take the remaining details and documents, then make the student account. */
function CompleteAdmission({ app, sections, busy, onSave, onAdmit }) {
  const [f, setF] = useState({
    name: app.name || '', fatherName: app.fatherName || '', phone: app.phone || '', guardianPhone: app.guardianPhone || '', cnic: app.cnic || '',
    dateOfBirth: String(app.dateOfBirth || '').slice(0, 10), gender: app.gender || '', previousQualification: app.previousQualification || '',
    marksPercent: app.marksPercent ?? '', address: app.address || '',
  });
  const [documents, setDocuments] = useState(app.documents || []);
  const [sectionId, setSectionId] = useState('');
  const [saved, setSaved] = useState(false);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setSaved(false); };
  const details = () => ({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')), ...(f.marksPercent !== '' ? { marksPercent: Number(f.marksPercent) } : {}), documents });
  const input = (k, label, props = {}) => <Field label={label}><input className="feham-field" value={f[k]} onChange={set(k)} {...props} /></Field>;
  const missing = (app.requiredDocuments || ums.ADMISSION_DOCUMENTS).filter((d) => !documents.includes(d));
  return (
    <form className="mt-4 border border-slate-200 rounded-lg p-3" aria-label="Complete the admission" onSubmit={(e) => { e.preventDefault(); onAdmit(details(), sectionId); }}>
      <p className="text-sm font-semibold text-gray-800">Complete the admission</p>
      <p className="text-xs text-gray-600 mb-3">When the student is here: check the documents, fill in the remaining details, then make the account.</p>
      <FormGrid>
        {input('name', 'Full name', { required: true, maxLength: 120 })}
        {input('fatherName', 'Father / guardian name', { maxLength: 120 })}
        {input('phone', 'Phone', { type: 'tel', maxLength: 30 })}
        {input('guardianPhone', 'Father / guardian phone', { type: 'tel', maxLength: 30 })}
        {input('cnic', 'CNIC / B-Form', { maxLength: 20 })}
        {input('dateOfBirth', 'Date of birth', { type: 'date' })}
        <Field label="Gender"><select className="feham-field" value={f.gender} onChange={set('gender')}><option value="">Not given</option><option>Female</option><option>Male</option><option>Other</option></select></Field>
        {input('previousQualification', 'Last qualification', { maxLength: 200 })}
        {input('marksPercent', 'Marks %', { type: 'number', min: 0, max: 100, step: 0.1 })}
        {input('address', 'Home address', { maxLength: 500 })}
      </FormGrid>
      <fieldset className="mt-3">
        <legend className="text-sm font-medium text-gray-700">Documents received</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1 text-sm">
          {ums.ADMISSION_DOCUMENTS.map((d) => (
            <label key={d} className="inline-flex items-center gap-2 py-1.5"><input type="checkbox" checked={documents.includes(d)} onChange={(e) => { setDocuments((xs) => (e.target.checked ? [...xs, d] : xs.filter((x) => x !== d))); setSaved(false); }} /> {d}</label>
          ))}
        </div>
        {missing.length > 0 && <p className="text-xs text-amber-800 mt-1">Not received yet: {missing.join(', ')}. You can still make the account.</p>}
      </fieldset>
      <div className="flex flex-wrap gap-2 items-center justify-end mt-3">
        {saved && <p className="text-sm text-emerald-800 mr-auto" role="status">Details saved.</p>}
        <select className="feham-field max-w-sm" value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label="Class section">
          <option value="">{sections ? 'Choose the class section to join' : 'Loading sections…'}</option>
          {(sections || []).map((s) => <option key={s._id} value={s._id}>{s.name} · {s.semester || ''} · {s.offerings} offering(s)</option>)}
        </select>
        <button type="button" className="tdash-btn-ghost" disabled={busy || !f.name.trim()} onClick={async () => setSaved(await onSave(details()))}>Save details</button>
        <button type="submit" className="tdash-btn-primary" disabled={busy || !sectionId}>Admit and create account</button>
      </div>
    </form>
  );
}

function Review({ app: opened, emailOn, canCreate, canWrite, onClose, onSaved, onChanged }) {
  const [app, setApp] = useState(opened);
  const [sections, setSections] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [visit, setVisit] = useState({
    visitDate: opened.visitDate || '', visitTime: opened.visitTime || '', requiredDocuments: opened.requiredDocuments || ums.ADMISSION_DOCUMENTS, otherDocuments: opened.otherDocuments || '',
  });
  const visitChanged = !!visit.visitDate && (['visitDate', 'visitTime', 'otherDocuments'].some((k) => visit[k] !== (app[k] || '')) || visit.requiredDocuments.join() !== (app.requiredDocuments || ums.ADMISSION_DOCUMENTS).join());
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const open = !['Approved', 'Rejected'].includes(app.status);
  const accepted = app.status === 'Accepted';
  useEffect(() => { if (open) ums.admissionSections(app._id).then((d) => setSections(d.sections)).catch((e) => setErr(friendlyError(e))); }, [app._id, open]);
  async function act(fn, msg) {
    setBusy(true); setErr('');
    try { const r = await fn(); if (r?.stay) return true; if (r?.temporaryPassword) setResult(r); else onSaved(`${msg}${emailNote(r)}`); return true; } catch (e) { setErr(friendlyError(e)); return false; } finally { setBusy(false); }
  }
  if (result) {
    return (
      <Modal title="Student account created" onClose={() => onSaved(`Admitted${emailNote(result)}`)}>
        <div className="space-y-2 text-sm">
          <p><strong>{result.student.name}</strong> ({result.student.email}) was enrolled in {result.enrolledOfferings} course offering(s).</p>
          <p className="p-3 rounded bg-amber-50 text-amber-900"><KeyRound className="w-4 h-4 inline" /> One-time password: <code className="font-bold">{result.temporaryPassword}</code><br />{result.emailSent ? 'It was emailed to the student with their registration number; ' : 'Give it to the student; '}it is shown only once here and must be changed at first login.</p>
          {result.emailSent
            ? <p className="p-3 rounded bg-emerald-50 text-emerald-900 flex gap-2 items-start"><Mail className="w-4 h-4 mt-0.5 shrink-0" /> An email with the login details was sent to {result.item?.email}.</p>
            : result.emailSent === undefined
              ? <p className="p-3 rounded bg-sky-50 text-sky-900 flex gap-2 items-start"><Phone className="w-4 h-4 mt-0.5 shrink-0" /> <span>This server sends no emails. Copy the login details, then send them to <a className="font-semibold underline break-all" target="_blank" rel="noreferrer" href={gmailLink(result.item.email, `Admission complete - ${result.item.applicationNo}`, `Dear ${result.item.name},\n\nCongratulations! Your admission is complete. Your student login:\n\n[paste the login details here]\n\nAdmission Office`)}>{result.item.email}</a>{result.item.phone ? <> or <strong>{result.item.phone}</strong></> : ''}.</span></p>
              : <p className="p-3 rounded bg-red-50 text-red-800 flex gap-2 items-start"><MailWarning className="w-4 h-4 mt-0.5 shrink-0" /> The email with the login details could not be sent because sending failed. Please pass on the details yourself.</p>}
          <div className="flex flex-wrap items-center justify-end gap-2"><CopyButton label="Copy login details" text={`${result.student.name}\nLogin: ${window.location.origin}/login\nEmail: ${result.student.email}\nOne-time password: ${result.temporaryPassword}\nYou choose a new password at the first login.`} /><button type="button" className="tdash-btn-primary" onClick={() => onSaved(`Admitted${emailNote(result)}`)}>Done</button></div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={app.name} subtitle={`${app.applicationNo} · ${app.programId?.name} · applied ${ums.day(app.createdAt)} (${app.source})`} onClose={onClose} wide>
      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm mb-4">
        {[['Email', app.email], ['Phone', app.phone], ['CNIC', app.cnic], ['Date of birth', ums.day(app.dateOfBirth)], ['Gender', app.gender], ['Qualification', app.previousQualification], ['Marks', app.marksPercent != null ? `${app.marksPercent}%` : ''], ['Address', app.address], ['Father / guardian', [app.fatherName, app.guardianPhone].filter(Boolean).join(' · ')], ['Documents', app.documents?.join(', ')], ['Status', ums.ADMISSION_LABEL[app.status]], ['Remarks', app.remarks]].filter(([, v]) => v && v !== '—').map(([k, v]) => (
          <div key={k} className="flex gap-2"><dt className="text-gray-500 w-28 shrink-0">{k}</dt><dd className="text-gray-800">{v}</dd></div>
        ))}
        {app.studentUserId && <div className="flex gap-2"><dt className="text-gray-500 w-28">Student</dt><dd>{app.studentUserId.email} · {app.sectionId?.name} · {app.enrolledOfferings} offering(s)</dd></div>}
        {app.emailVerified && <div className="flex gap-2"><dt className="text-gray-500 w-28 shrink-0">Email check</dt><dd className="text-emerald-700 inline-flex items-center gap-1"><BadgeCheck className="w-4 h-4" /> Verified by code</dd></div>}
        {!app.emailVerified && app.source === 'online' && <div className="flex gap-2"><dt className="text-gray-500 w-28 shrink-0">Email check</dt><dd className="text-amber-800">Not checked by code</dd></div>}
      </dl>
      {app.emails?.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Emails to the applicant</p>
          <ul className="text-sm divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {app.emails.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="inline-flex items-center gap-2 min-w-0">{m.sent ? <Mail className="w-4 h-4 shrink-0 text-emerald-600" /> : <MailWarning className="w-4 h-4 shrink-0 text-red-600" />}<span className="break-words min-w-0">{m.kind === 'Message' ? m.subject : EMAIL_KINDS[m.kind] || m.kind}{m.by?.name && <span className="text-xs text-gray-500"> · by {m.by.name}</span>}</span></span>
                <span className={`text-xs ${m.sent ? 'text-gray-500' : 'text-red-700'}`}>{m.sent ? 'Sent' : 'Not sent'} · {new Date(m.at).toLocaleString()}</span>
                {m.message && <details className="basis-full text-xs text-gray-700"><summary className="cursor-pointer text-gray-500">Read the message</summary><p className="whitespace-pre-wrap break-words mt-1">{m.message}</p></details>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {canWrite && <EmailApplicant app={app} emailOn={emailOn} onSent={(item) => { setApp(item); onChanged(); }} />}
      <ErrorState message={err} />
      {open && canWrite && (
        <section className="space-y-3 border border-slate-200 rounded-lg p-3" aria-label="Decision">
          <p className="text-sm font-semibold text-gray-800">{accepted ? `Approved. Visit: ${visitDay(app.visitDate, app.visitTime) || 'no day given'}` : 'Decision'}</p>
          <VisitFields value={visit} onChange={setVisit} />
          <textarea className="feham-field" rows={2} maxLength={2000} aria-label="Message to the applicant" value={remarks} onChange={(e) => setRemarks(e.target.value)}
            placeholder="Extra message in the email (optional). To reject, write the reason here." />
          <div className="flex flex-wrap gap-2 justify-end">
            <button type="button" className="tdash-btn-ghost text-red-700" disabled={busy || !remarks.trim()} onClick={() => act(() => ums.updateAdmission(app._id, { status: 'Rejected', remarks }), 'Application rejected')}>Reject{emailOn && ' and email'}</button>
            {app.status === 'Submitted' && <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => act(() => ums.updateAdmission(app._id, { status: 'UnderReview', remarks: remarks || undefined }), 'Marked under review')}>Mark under review</button>}
            <button type="button" className="tdash-btn-primary" disabled={busy || (visit.visitTime && !visit.visitDate) || (accepted && !visitChanged)} onClick={() => act(() => ums.updateAdmission(app._id, { status: 'Accepted', ...visit, remarks: remarks || (accepted ? '' : undefined) }), accepted ? 'New visit time saved' : emailOn ? 'Application approved' : 'Application approved. Open it again to write to the applicant')}>{accepted ? 'Change the visit' : 'Approve'}{emailOn && ' and email'}</button>
          </div>
        </section>
      )}
      {open && canCreate && (accepted || app.source === 'office') && (
        <CompleteAdmission app={app} sections={sections} busy={busy}
          onSave={(details) => act(async () => { const r = await ums.updateAdmission(app._id, details); setApp(r.item); onChanged(); return { stay: true }; })}
          onAdmit={(details, sectionId) => act(async () => { await ums.updateAdmission(app._id, details); return ums.approveAdmission(app._id, { sectionId }); }, 'Admitted')} />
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
  const [params, setParams] = useSearchParams();
  const wanted = params.get('open'); // from a notification
  const load = useCallback(() => ums.admissions(filters).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(friendlyError(e))), [filters]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  // A new application appears by itself.
  useEffect(() => {
    const onNote = (e) => { if (e.detail?.type === 'admission') load(); };
    window.addEventListener('feham:notification', onNote);
    return () => window.removeEventListener('feham:notification', onNote);
  }, [load]);
  const closeReview = useCallback(() => {
    setOpen(null);
    setParams((p) => { const next = new URLSearchParams(p); next.delete('open'); return next; }, { replace: true });
  }, [setParams]);
  useEffect(() => {
    if (!wanted) return;
    ums.admission(wanted).then((d) => setOpen(d.item)).catch((e) => setErr(friendlyError(e)));
  }, [wanted]);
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
        subtitle="Approve or reject an application and the applicant gets an email. When the approved applicant visits the department, take the remaining details and make the student account."
        actions={<>
          <a href="/apply" target="_blank" rel="noreferrer" className="tdash-btn-ghost"><ExternalLink className="w-4 h-4" /> Public form</a>
          <ExportButtons onExport={(type) => ums.exportAdmissions({ status: filters.status }, type).catch((e) => setErr(friendlyError(e)))} />
          {canReview && <PrimaryAdd label="Add application" onClick={() => setAdding(true)} />}
        </>}
      />
      <Toast message={toast} />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
        {STATUSES.map((s) => (
          <button key={s} type="button" className="tdash-card text-left" onClick={() => setFilters((f) => ({ ...f, status: f.status === s ? '' : s }))}>
            <p className="text-xs text-gray-500">{ums.ADMISSION_LABEL[s]}</p><p className="text-2xl font-bold">{data?.counts?.[s] || 0}</p>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        <input className="feham-field max-w-xs" placeholder="Search name, email, number" value={filters.q} onChange={set('q')} />
        <select className="feham-field max-w-[12rem]" value={filters.status} onChange={set('status')} aria-label="Status"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{ums.ADMISSION_LABEL[s]}</option>)}</select>
        <select className="feham-field max-w-[14rem]" value={filters.programId} onChange={set('programId')} aria-label="Program"><option value="">All programs</option>{programs.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
      </div>
      <ErrorState message={err} onRetry={load} />
      <DataTable columns={columns} rows={data?.items} loading={!data && !err} />
      {adding && <NewApplication programs={programs} onClose={() => setAdding(false)} onSaved={(m) => { setAdding(false); flash(m); load(); }} />}
      {open && <Review key={open._id} app={open} emailOn={!!data?.emailOn} canWrite={canReview} onChanged={load} canCreate={canReview && can('admission.students.create')} onClose={closeReview} onSaved={(m) => { closeReview(); flash(m); load(); window.dispatchEvent(new Event('feham:admissions-changed')); }} />}
    </AcademicShell>
  );
}
