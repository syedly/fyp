/**
 * Student: Leave Application (spec v2 Phase 11). Pick a template, fill the leave type, reason and dates, attach
 * supporting documents, check the A4 letter preview and submit it to the Student Affairs office. The student's
 * details and today's date are filled in by the server; the letter can be downloaded as a PDF at any time and
 * its status (pending, approved, rejected) is shown in the list.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Clock, Download, Eye, FilePlus2, FileSignature, Inbox, Maximize2, Paperclip, PenLine, RotateCcw, X } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import LeaveLetter, { daysBetween, fmtLetterDate } from '../components/leave/LeaveLetter';
import { friendlyError } from '../lib/api';
import * as comm from '../lib/commStore';

const LINKS = [
  { to: '/student/leave', label: 'Leave application', icon: <FileSignature className="w-4 h-4" /> },
  { to: '/student/attendance', label: 'Attendance', icon: <CalendarCheck className="w-4 h-4" /> },
  { to: '/student/timetable', label: 'Timetable', icon: <Clock className="w-4 h-4" /> },
  { to: '/student/applications', label: 'All applications', icon: <Inbox className="w-4 h-4" /> },
];
const STATUS_TEXT = { Submitted: 'Pending', InReview: 'In review', Approved: 'Approved', Rejected: 'Rejected', Withdrawn: 'Withdrawn' };
const mb = (bytes) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
const isoShift = (iso, days) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

/** Fills a template's letter text with the leave details. */
export function fillTemplate(tpl, f, student) {
  const days = daysBetween(f.fromDate, f.toDate);
  const values = {
    reason: f.leaveReason.trim() || '…', from: fmtLetterDate(f.fromDate), to: fmtLetterDate(f.toDate), days: days > 0 ? days : '…',
    name: student?.name || '', program: student?.program || '', semester: student?.semester || '', registrationNo: student?.registrationNo || '',
  };
  return (tpl?.body || '').replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}

function TemplatePicker({ templates, onPick, onCancel }) {
  return (
    <section className="feham-card p-5 mb-6" aria-labelledby="leave-pick">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <h3 id="leave-pick" className="font-display font-bold text-lg text-[#1e2f4d]">1. Choose a leave template</h3>
        <button type="button" className="text-sm text-gray-600 inline-flex items-center gap-1" onClick={onCancel}><X className="w-4 h-4" /> Cancel</button>
      </div>
      <div className="leave-templates">
        {templates.map((t) => (
          <button key={t.key} type="button" className="leave-template" onClick={() => onPick(t)}>
            <FileSignature className="w-5 h-5 text-[#0f766e]" />
            <strong>{t.title}</strong>
            <span>{t.description}</span>
            <em>{t.leaveType}</em>
          </button>
        ))}
      </div>
    </section>
  );
}

function LeaveComposer({ form, tpl, onBack, onDone }) {
  const { limits, student, university, today, leaveTypes } = form;
  const [f, setF] = useState({ leaveType: tpl.leaveType, leaveReason: '', fromDate: today, toDate: today });
  const [body, setBody] = useState('');
  const [edited, setEdited] = useState(false);
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState('form');
  const [big, setBig] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const filled = useMemo(() => fillTemplate(tpl, f, student), [tpl, f, student]);
  const text = edited ? body : filled;
  const days = daysBetween(f.fromDate, f.toDate);
  const minDate = isoShift(today, -limits.pastDays);

  function addFiles(e) {
    const picked = [...e.target.files];
    e.target.value = '';
    const bad = picked.find((x) => !limits.exts.includes(x.name.split('.').pop().toLowerCase()));
    if (bad) return setErr(`${bad.name}: only ${limits.exts.join(', ')} files can be attached`);
    const big = picked.find((x) => x.size > limits.fileMb * 1048576);
    if (big) return setErr(`${big.name} is larger than ${limits.fileMb} MB`);
    const next = [...files, ...picked];
    if (next.length > limits.files) return setErr(`You can attach at most ${limits.files} files`);
    setErr(''); setFiles(next);
    return undefined;
  }

  function problem() {
    if (f.leaveReason.trim().length < 3) return 'Write a short reason (at least 3 characters)';
    if (!f.fromDate || !f.toDate) return 'Choose the start and end dates';
    if (f.toDate < f.fromDate) return 'The end date is before the start date';
    if (days > limits.maxDays) return `A leave application can cover at most ${limits.maxDays} days`;
    if (f.fromDate < minDate) return `Leave can be applied for at most ${limits.pastDays} days after it started`;
    if (text.trim().length < 20) return 'The letter is too short';
    return '';
  }

  async function submit(e) {
    e.preventDefault();
    const p = problem();
    if (p) { setErr(p); setView('form'); return; }
    setSaving(true); setErr('');
    const fd = new FormData();
    fd.append('template', tpl.key);
    fd.append('leaveType', f.leaveType);
    fd.append('leaveReason', f.leaveReason.trim());
    fd.append('details', text.trim());
    fd.append('fromDate', f.fromDate);
    fd.append('toDate', f.toDate);
    files.forEach((x) => fd.append('attachments', x));
    try { const r = await comm.submitLeave(fd); onDone(r.application); } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }

  const letterProps = {
    university, student, date: today, subject: tpl.subject, body: text, leaveType: f.leaveType, reason: f.leaveReason, fromDate: f.fromDate, toDate: f.toDate, files: files.map((x) => x.name),
  };
  const missing = ['registrationNo', 'program', 'department', 'semester'].filter((k) => !student?.[k]);
  return (
    <form onSubmit={submit} className="mb-6" aria-label="New leave application">
      <div className="leave-toggle" role="tablist" aria-label="Form or preview">
        <button type="button" role="tab" aria-selected={view === 'form'} className={view === 'form' ? 'is-on' : ''} onClick={() => setView('form')}><PenLine className="w-4 h-4" /> Form</button>
        <button type="button" role="tab" aria-selected={view === 'preview'} className={view === 'preview' ? 'is-on' : ''} onClick={() => setView('preview')}><Eye className="w-4 h-4" /> Preview</button>
      </div>
      <div className="leave-compose">
        <div className={`feham-card p-5 space-y-3 leave-pane ${view === 'form' ? 'is-on' : ''}`}>
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="font-display font-bold text-lg text-[#1e2f4d]">2. {tpl.title}</h3>
            <button type="button" className="text-sm text-[#0f766e] underline" onClick={onBack}>Change template</button>
          </div>
          <div className="leave-student text-sm">
            <span><b>{student?.name}</b></span>
            <span>{student?.registrationNo || 'No registration number'}</span>
            <span>{[student?.program, student?.department].filter(Boolean).join(' · ') || 'No program on record'}</span>
            <span>{[student?.semester, student?.section && `Section ${student.section}`].filter(Boolean).join(' · ')}</span>
          </div>
          {missing.length > 0 && <p className="text-xs text-amber-800 bg-amber-50 p-2 rounded">Some of your details are not on record ({missing.join(', ')}). The letter is sent without them; ask the admin office to update your profile.</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm">Leave type
              <select className="feham-field mt-1" value={f.leaveType} onChange={set('leaveType')}>{leaveTypes.map((t) => <option key={t}>{t}</option>)}</select>
            </label>
            <label className="text-sm">Reason (short)
              <input className="feham-field mt-1" required minLength={3} maxLength={200} placeholder="e.g. Viral fever" value={f.leaveReason} onChange={set('leaveReason')} />
            </label>
            <label className="text-sm">From
              <input type="date" required className="feham-field mt-1" min={minDate} value={f.fromDate} onChange={set('fromDate')} />
            </label>
            <label className="text-sm">To
              <input type="date" required className="feham-field mt-1" min={f.fromDate || minDate} value={f.toDate} onChange={set('toDate')} />
            </label>
          </div>
          <p className="text-xs text-gray-500">{days > 0 ? `${days} day(s).` : ''} When approved, every class in these dates is marked Approved Leave and your teachers see the reason.</p>
          <label className="text-sm block">
            <span className="flex justify-between items-center gap-2">
              Letter
              {edited && <button type="button" className="text-xs text-[#0f766e] inline-flex items-center gap-1" onClick={() => { setEdited(false); setBody(''); }}><RotateCcw className="w-3 h-3" /> Reset to template</button>}
            </span>
            <textarea
              className="feham-field mt-1"
              rows={8}
              maxLength={5000}
              value={text}
              onChange={(e) => { setEdited(true); setBody(e.target.value); }}
              aria-describedby="leave-letter-hint"
            />
            <span id="leave-letter-hint" className="text-xs text-gray-500">{edited ? 'Edited by you. Changing the reason or dates no longer updates the text.' : 'Filled from the template; it updates as you type. You can edit it.'}</span>
          </label>
          <div className="text-sm">
            <span className="block">Supporting documents <span className="text-xs text-gray-500">(up to {limits.files}, {limits.fileMb} MB each: {limits.exts.join(', ')})</span></span>
            {tpl.attachmentHint && <span className="block text-xs text-gray-500">Suggested: {tpl.attachmentHint}</span>}
            <ul className="mt-2 space-y-1">
              {files.map((x, i) => (
                <li key={`${x.name}-${i}`} className="leave-file">
                  <Paperclip className="w-4 h-4 text-gray-500" /><span className="truncate">{x.name}</span><small>{mb(x.size)}</small>
                  <button type="button" aria-label={`Remove ${x.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
            {files.length < limits.files && (
              <label className="leave-attach mt-2">
                <Paperclip className="w-4 h-4" /> Attach a file
                <input type="file" multiple accept={limits.exts.map((x) => `.${x}`).join(',')} onChange={addFiles} className="sr-only" />
              </label>
            )}
          </div>
          <ErrorState message={err} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="border px-4 py-2 rounded text-sm" onClick={onBack}>Back</button>
            <button type="button" className="border px-4 py-2 rounded text-sm leave-preview-btn" onClick={() => setView('preview')}><Eye className="w-4 h-4 inline" /> Preview</button>
            <button type="submit" className="feham-btn" disabled={saving}>{saving ? 'Submitting…' : 'Submit application'}</button>
          </div>
        </div>
        <div className={`leave-pane ${view === 'preview' ? 'is-on' : ''}`}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-xs text-gray-500">3. Preview: this is how the Student Affairs office receives your application.</p>
            <button type="button" className="leave-chip leave-fullsize shrink-0" onClick={() => setBig(true)}><Maximize2 className="w-4 h-4" /> Full size</button>
          </div>
          <LeaveLetter {...letterProps} />
          <div className="flex justify-end gap-2 mt-3 leave-preview-actions">
            <button type="button" className="border px-4 py-2 rounded text-sm" onClick={() => setView('form')}>Edit</button>
            <button type="submit" className="feham-btn" disabled={saving}>{saving ? 'Submitting…' : 'Submit application'}</button>
          </div>
        </div>
      </div>
      {big && (
        <div className="leave-big" role="dialog" aria-modal="true" aria-label="Leave application, full size" onClick={(e) => { if (e.target === e.currentTarget) setBig(false); }} onKeyDown={(e) => { if (e.key === 'Escape') setBig(false); }}>
          <div className="leave-big-inner">
            <button type="button" className="leave-chip leave-big-close" autoFocus onClick={() => setBig(false)}><X className="w-4 h-4" /> Close</button>
            <LeaveLetter {...letterProps} />
          </div>
        </div>
      )}
    </form>
  );
}

function LeaveCard({ a, onWithdraw, onError }) {
  const [busy, setBusy] = useState('');
  async function run(key, fn) {
    setBusy(key);
    try { await fn(); } catch (e) { onError(friendlyError(e)); } finally { setBusy(''); }
  }
  const days = a.fromDate && a.toDate ? daysBetween(a.fromDate.slice(0, 10), a.toDate.slice(0, 10)) : 0;
  return (
    <article className="feham-card p-4 leave-card">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="font-medium text-gray-800">{a.leaveType || 'Leave'}{a.leaveReason ? ` — ${a.leaveReason}` : ''}</p>
          <p className="text-xs text-gray-500">{a.applicationNo} · {fmtLetterDate(a.fromDate)} to {fmtLetterDate(a.toDate)} ({days} day{days === 1 ? '' : 's'}) · submitted {comm.when(a.createdAt)}</p>
        </div>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full h-fit ${comm.APP_STATUS_STYLE[a.status]}`}>{STATUS_TEXT[a.status] || a.status}</span>
      </div>
      {a.remarks && <p className="text-sm mt-2 p-2 rounded bg-gray-50"><strong>Office remarks:</strong> {a.remarks}</p>}
      {a.leaveImpact?.appliedAt && <p className="text-xs text-gray-600 mt-2">Attendance updated: {a.leaveImpact.classes} class(es) and {a.leaveImpact.makeups} makeup class(es) marked Approved Leave.</p>}
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" className="leave-chip" disabled={busy === 'pdf'} onClick={() => run('pdf', () => comm.downloadLeavePdf(a._id, a.applicationNo))}>
          <Download className="w-4 h-4" /> {busy === 'pdf' ? 'Preparing…' : 'Download PDF'}
        </button>
        {(a.attachments || []).map((f) => (
          <button key={f.index} type="button" className="leave-chip" disabled={busy === `f${f.index}`} onClick={() => run(`f${f.index}`, () => comm.downloadAttachment(a._id, f.index, f.originalName))}>
            <Paperclip className="w-4 h-4" /> <span className="truncate max-w-[12rem]">{f.originalName}</span>
          </button>
        ))}
        {a.status === 'Submitted' && <button type="button" className="text-red-700 text-xs underline ml-auto" onClick={() => onWithdraw(a)}>Withdraw</button>}
      </div>
    </article>
  );
}

export default function StudentLeavePage() {
  const [form, setForm] = useState(null);
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState(null);
  const [step, setStep] = useState('list'); // list | pick | compose
  const [tpl, setTpl] = useState(null);
  const [filter, setFilter] = useState('');
  const load = useCallback(() => {
    setErr('');
    comm.myApplications().then((d) => setItems(d.applications.filter((a) => a.type === 'Leave'))).catch((e) => setErr(friendlyError(e)));
  }, []);
  useEffect(() => { load(); comm.leaveForm().then(setForm).catch((e) => setErr(friendlyError(e))); }, [load]);

  async function withdraw(a) {
    if (!window.confirm(`Withdraw ${a.applicationNo}?`)) return;
    try { await comm.withdrawApplication(a._id); load(); } catch (e) { setErr(friendlyError(e)); }
  }
  const counts = useMemo(() => (items || []).reduce((c, a) => ({ ...c, [a.status]: (c[a.status] || 0) + 1 }), {}), [items]);
  const shown = (items || []).filter((a) => !filter || a.status === filter || (filter === 'Submitted' && a.status === 'InReview'));

  return (
    <AppShell
      kicker="Student"
      title="Leave Application"
      subtitle="Write a leave letter from a template, attach documents and send it to the Student Affairs office."
      links={LINKS}
      actions={step === 'list' && form && <button type="button" className="feham-btn" onClick={() => { setMsg(null); setStep('pick'); }}><FilePlus2 className="w-4 h-4" /> New leave application</button>}
    >
      {msg && (
        <div className="feham-card p-3 mb-4 text-sm text-emerald-800 bg-emerald-50 flex flex-wrap items-center gap-2" role="status">
          <span className="flex-1">{msg.applicationNo} was sent to the Student Affairs office. You will be notified when it is decided.</span>
          <button type="button" className="leave-chip" onClick={() => comm.downloadLeavePdf(msg._id, msg.applicationNo).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> Download PDF</button>
        </div>
      )}
      <ErrorState message={err} onRetry={load} />
      {step === 'pick' && form && <TemplatePicker templates={form.templates} onCancel={() => setStep('list')} onPick={(t) => { setTpl(t); setStep('compose'); }} />}
      {step === 'compose' && form && tpl && (
        <LeaveComposer key={tpl.key} form={form} tpl={tpl} onBack={() => setStep('pick')} onDone={(a) => { setMsg(a); setFilter(''); setItems((x) => [a, ...(x || [])]); setStep('list'); load(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
      )}
      {step === 'list' && (
        <>
          <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter by status">
            {[['', 'All'], ['Submitted', 'Pending'], ['Approved', 'Approved'], ['Rejected', 'Rejected']].map(([k, label]) => (
              <button key={label} type="button" aria-pressed={filter === k} className={`leave-filter ${filter === k ? 'is-on' : ''}`} onClick={() => setFilter(k)}>
                {label}{k && counts[k] ? ` (${counts[k]})` : ''}
              </button>
            ))}
          </div>
          {!items ? !err && <LoadingState /> : shown.length === 0 ? (
            <EmptyState title={items.length ? 'No applications with this status' : 'No leave applications yet'}>
              {!items.length && <p className="text-sm text-gray-500">Use “New leave application” to write one. Other requests (certificates, complaints) are on <Link className="underline" to="/student/applications">Applications</Link>.</p>}
            </EmptyState>
          ) : (
            <div className="space-y-3">{shown.map((a) => <LeaveCard key={a._id} a={a} onWithdraw={withdraw} onError={setErr} />)}</div>
          )}
        </>
      )}
    </AppShell>
  );
}
