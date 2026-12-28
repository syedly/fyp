/**
 * Coursework panels shared by the teacher course workspace and the student course page:
 * course materials (uploaded files), assignments + submissions + grading, course announcements and
 * attendance percentage with shortage alerts. The server decides what each user may see or do;
 * `isOwner` only chooses which controls to show.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, FileUp, Megaphone, Pin, Plus, Trash2, X } from 'lucide-react';
import { apiJSON, apiDownload, friendlyError } from '../../lib/api';
import { EmptyState, ErrorState, LoadingState, formatDate } from '../ui';

const ACCEPT = '.pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.zip';
const MAX_MB = 20;

function useData(path) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    apiJSON(path)
      .then((data) => setState({ data, loading: false, error: '' }))
      .catch((e) => setState({ data: null, loading: false, error: friendlyError(e) }));
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

const sizeText = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const toLocalInput = (d) => {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 16);
};

function FileButton({ path, file, label }) {
  const [err, setErr] = useState('');
  if (!file) return null;
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        className="inline-flex items-center gap-1 text-sm text-blue-700 hover:underline"
        onClick={() => { setErr(''); apiDownload(path, file.originalName).catch((e) => setErr(friendlyError(e))); }}
      >
        <Download className="w-4 h-4" /> {label || file.originalName} <span className="text-gray-400">({sizeText(file.size)})</span>
      </button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}

function pickFile(e, setFile, setError) {
  const f = e.target.files?.[0] || null;
  if (f && f.size > MAX_MB * 1048576) {
    setError(`The file is larger than ${MAX_MB} MB.`);
    e.target.value = '';
    return;
  }
  setError('');
  setFile(f);
}

const Section = ({ title, action, children }) => (
  <section className="mt-2 mb-8">
    <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
      <h3 className="font-display font-bold text-lg text-gray-700">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

/* ───────────────────────── Materials ───────────────────────── */

export function MaterialsPanel({ courseId, isOwner }) {
  const { data, loading, error, reload } = useData(`/courses/${courseId}/lectures`);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', category: 'material', richTextBody: '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const items = (data?.lectures || []).filter((l) => l.type === 'upload');

  async function upload(e) {
    e.preventDefault();
    if (!file) { setMsg('Choose a file to upload.'); return; }
    setBusy(true); setMsg('');
    try {
      const fd = new FormData();
      fd.append('title', form.title.trim() || file.name);
      fd.append('category', form.category);
      if (form.richTextBody.trim()) fd.append('richTextBody', form.richTextBody.trim());
      fd.append('file', file);
      await apiJSON(`/courses/${courseId}/lectures/upload`, { method: 'POST', body: fd });
      setForm({ title: '', category: 'material', richTextBody: '' }); setFile(null); setOpen(false);
      reload();
    } catch (err) { setMsg(friendlyError(err)); } finally { setBusy(false); }
  }

  async function remove(item) {
    if (!window.confirm(`Delete "${item.title}"? Students will no longer see it.`)) return;
    try { await apiJSON(`/lectures/${item._id}`, { method: 'DELETE' }); reload(); } catch (err) { setMsg(friendlyError(err)); }
  }

  return (
    <Section
      title="Course materials"
      action={isOwner && !open && (
        <button type="button" className="feham-btn text-sm px-3 py-2" onClick={() => setOpen(true)}>
          <FileUp className="w-4 h-4" /> Upload material
        </button>
      )}
    >
      <ErrorState message={msg} />
      {open && (
        <form onSubmit={upload} className="feham-card p-4 mb-4 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm">Title
              <input className="feham-field w-full mt-1" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Week 3 slides" />
            </label>
            <label className="text-sm">Kind
              <select className="feham-field w-full mt-1" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="material">Material (slides, notes, handout)</option>
                <option value="lecture">Lecture file</option>
              </select>
            </label>
          </div>
          <label className="text-sm block">Note for students (optional)
            <textarea className="feham-field w-full mt-1" rows={2} maxLength={5000} value={form.richTextBody} onChange={(e) => setForm({ ...form, richTextBody: e.target.value })} />
          </label>
          <label className="text-sm block">File (PDF, PowerPoint, Word, Excel, text, images or ZIP; up to {MAX_MB} MB)
            <input type="file" accept={ACCEPT} className="block mt-1 text-sm" onChange={(e) => pickFile(e, setFile, setMsg)} />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="feham-btn text-sm px-4 py-2" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
            <button type="button" className="border px-4 py-2 rounded text-sm" onClick={() => { setOpen(false); setFile(null); }}>Cancel</button>
          </div>
        </form>
      )}
      {loading && <LoadingState text="Loading materials…" />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState title="No materials yet">{isOwner ? 'Upload slides, notes or handouts for your students.' : 'Your teacher has not uploaded any files yet.'}</EmptyState>
      )}
      <div className="space-y-3">
        {items.map((m) => (
          <div key={m._id} className="feham-card p-4 flex flex-wrap justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-gray-800">{m.title} <span className="feham-chip ml-1">{m.category === 'lecture' ? 'lecture' : 'material'}</span></p>
              {m.richTextBody && <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{m.richTextBody}</p>}
              <p className="text-xs text-gray-400 mt-1">Added {formatDate(m.createdAt)}</p>
              <div className="mt-2"><FileButton path={`/lectures/${m._id}/file`} file={m.file} /></div>
            </div>
            {isOwner && (
              <button type="button" className="inline-flex items-center gap-1 text-sm text-red-600 hover:underline self-start" onClick={() => remove(m)}>
                <Trash2 className="w-4 h-4" /> Delete
              </button>
            )}
          </div>
        ))}
      </div>
    </Section>
  );
}

/* ───────────────────────── Assignments ───────────────────────── */

const EMPTY_ASSIGNMENT = { title: '', description: '', dueAt: '', totalMarks: 10, allowLate: false };

/** Combined class: send work to everyone or only to chosen programs/sections (empty = everyone). */
export function TargetPicker({ groups, value, onChange }) {
  const all = value.length === 0;
  const toggle = (id) => {
    const next = value.includes(id) ? value.filter((x) => x !== id) : [...value, id];
    onChange(next.length === groups.length ? [] : next);
  };
  return (
    <fieldset className="text-sm">
      <legend className="font-medium">Who gets this</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
        <label className="flex items-center gap-2"><input type="radio" checked={all} onChange={() => onChange([])} /> All students</label>
        <label className="flex items-center gap-2"><input type="radio" checked={!all} onChange={() => onChange(all ? [String(groups[0]?.offeringId)] : value)} /> Selected programs/sections</label>
      </div>
      {!all && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
          {groups.map((g) => (
            <label key={g.offeringId} className="flex items-center gap-2">
              <input type="checkbox" checked={value.includes(String(g.offeringId))} onChange={() => toggle(String(g.offeringId))} />
              {g.label}{g.students != null && <span className="text-gray-400">({g.students})</span>}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

const targetText = (a, groups) => {
  if (!groups || !a.targetOfferingIds?.length) return '';
  const names = groups.filter((g) => a.targetOfferingIds.some((id) => String(id) === String(g.offeringId))).map((g) => g.label);
  return names.length ? `for ${names.join(', ')}` : '';
};

function AssignmentForm({ courseId, initial, combined, onDone, onCancel }) {
  const [targets, setTargets] = useState(() => (initial?.targetOfferingIds || []).map(String));
  const [form, setForm] = useState(initial
    ? { title: initial.title, description: initial.description || '', dueAt: toLocalInput(initial.dueAt), totalMarks: initial.totalMarks, allowLate: !!initial.allowLate }
    : EMPTY_ASSIGNMENT);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function save(e) {
    e.preventDefault();
    if (!form.title.trim() || !form.dueAt) { setMsg('Title and due date are required.'); return; }
    setBusy(true); setMsg('');
    try {
      const fd = new FormData();
      fd.append('title', form.title.trim());
      fd.append('description', form.description);
      fd.append('dueAt', new Date(form.dueAt).toISOString());
      fd.append('totalMarks', String(form.totalMarks));
      fd.append('allowLate', form.allowLate ? 'true' : 'false');
      if (file) fd.append('file', file);
      if (combined) fd.append('targetOfferingIds', JSON.stringify(targets));
      if (initial) await apiJSON(`/assignments/${initial._id}`, { method: 'PATCH', body: fd });
      else await apiJSON(`/courses/${courseId}/assignments`, { method: 'POST', body: fd });
      onDone();
    } catch (err) { setMsg(friendlyError(err)); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="feham-card p-4 mb-4 space-y-3">
      <ErrorState message={msg} />
      <label className="text-sm block">Title
        <input className="feham-field w-full mt-1" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      </label>
      <label className="text-sm block">Instructions
        <textarea className="feham-field w-full mt-1" rows={4} maxLength={10000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="text-sm">Due date and time
          <input type="datetime-local" className="feham-field w-full mt-1" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
        </label>
        <label className="text-sm">Total marks
          <input type="number" min={1} max={1000} className="feham-field w-full mt-1" value={form.totalMarks} onChange={(e) => setForm({ ...form, totalMarks: e.target.value })} />
        </label>
        <label className="text-sm flex items-center gap-2 mt-6">
          <input type="checkbox" checked={form.allowLate} onChange={(e) => setForm({ ...form, allowLate: e.target.checked })} />
          Accept late work (flagged late)
        </label>
      </div>
      {combined?.groups?.length > 1 && <TargetPicker groups={combined.groups} value={targets} onChange={setTargets} />}
      <label className="text-sm block">{initial?.attachment ? 'Replace brief file (optional)' : 'Brief file (optional)'}
        <input type="file" accept={ACCEPT} className="block mt-1 text-sm" onChange={(e) => pickFile(e, setFile, setMsg)} />
      </label>
      <div className="flex gap-2">
        <button type="submit" className="feham-btn text-sm px-4 py-2" disabled={busy}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Create assignment'}</button>
        <button type="button" className="border px-4 py-2 rounded text-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Result of the teacher's "Check": text overlap inside this assignment and the AI writing review. */
function SubmissionCheck({ similarity, ai }) {
  if (!similarity?.checkedAt) return null;
  return (
    <div className="grid gap-3 md:grid-cols-2 py-3 text-sm">
      <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
        <h5 className="font-semibold text-teal-900">Text overlap: {similarity.overlapPercent}%</h5>
        <p className="mt-1 text-teal-900">
          {similarity.comparedCount
            ? <>Compared with {similarity.comparedCount} other submission{similarity.comparedCount === 1 ? '' : 's'} of this assignment.{similarity.overlapPercent > 0 && similarity.matchingStudentId?.name ? ` Closest: ${similarity.matchingStudentId.name}.` : ''}</>
            : 'There is no other readable submission to compare with yet.'}
        </p>
        {similarity.matchingExcerpts?.length > 0 && <ul className="mt-2 list-disc pl-5 text-teal-900">{similarity.matchingExcerpts.map((x) => <li key={x}><q>{x}</q></li>)}</ul>}
        <p className="mt-2 text-xs text-teal-800">The share of equal five-word phrases. A lead for a conversation, not a plagiarism finding.</p>
      </div>
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
        <h5 className="font-semibold text-amber-900">AI writing review</h5>
        {ai?.status === 'complete' ? (
          <>
            {ai.summary && <p className="mt-1 text-amber-900">{ai.summary}</p>}
            {ai.observations?.length > 0 && <ul className="mt-2 list-disc pl-5 text-amber-900">{ai.observations.map((o) => <li key={o.evidence}><q>{o.evidence}</q> — {o.note}</li>)}</ul>}
            <p className="mt-2 text-xs text-amber-800">{ai.caveat}</p>
          </>
        ) : <p className="mt-1 text-amber-900">Not available: {ai?.errorMessage || 'the AI did not answer.'}</p>}
      </div>
    </div>
  );
}

function GradingView({ assignment, onClose, onChanged }) {
  const [group, setGroup] = useState('');
  const { data, loading, error, reload } = useData(`/assignments/${assignment._id}/submissions${group ? `?offeringId=${group}` : ''}`);
  const [drafts, setDrafts] = useState({});
  const [msg, setMsg] = useState('');
  const [checking, setChecking] = useState('');
  const [checks, setChecks] = useState({}); // results of this visit; they replace the loaded ones

  async function check(sub) {
    setMsg(''); setChecking(sub._id);
    try {
      const { submission } = await apiJSON(`/submissions/${sub._id}/review`, { method: 'POST' });
      setChecks((c) => ({ ...c, [sub._id]: submission }));
    } catch (err) { setMsg(friendlyError(err)); }
    setChecking('');
  }

  async function grade(sub) {
    const d = drafts[sub._id] || {};
    const marks = d.marks ?? sub.marks;
    if (marks === '' || marks == null) { setMsg('Enter marks first.'); return; }
    setMsg('');
    try {
      await apiJSON(`/submissions/${sub._id}/grade`, { method: 'PATCH', body: JSON.stringify({ marks: Number(marks), feedback: d.feedback ?? sub.feedback ?? '' }) });
      reload(); onChanged();
    } catch (err) { setMsg(friendlyError(err)); }
  }

  return (
    <div className="feham-card p-4 mb-4">
      <div className="flex justify-between items-center mb-3">
        <h4 className="font-semibold text-gray-800">Submissions — {assignment.title} <span className="text-gray-400 text-sm">(out of {assignment.totalMarks})</span></h4>
        <button type="button" className="text-gray-500 hover:text-gray-800" onClick={onClose} aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <ErrorState message={msg} />
      {data?.combined && (
        <label className="text-sm flex items-center gap-2 mb-3">Program / section
          <select className="feham-field !w-auto" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All</option>
            {data.combined.groups.map((g) => <option key={g.offeringId} value={g.offeringId}>{g.label}</option>)}
          </select>
        </label>
      )}
      {loading && <LoadingState text="Loading submissions…" />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 pr-3">Student</th><th className="pr-3">Work</th><th className="pr-3">Submitted</th><th className="pr-3">Marks</th><th className="pr-3">Feedback</th><th /></tr></thead>
            <tbody>
              {data.rows.map(({ student, submission: s, leftCourse }) => (
                <React.Fragment key={student._id}>
                <tr className="border-t align-top">
                  <td className="py-2 pr-3">{student.name}<div className="text-xs text-gray-400">{student.email}{leftCourse ? ' · left course' : ''}</div>{(student.program || student.section) && <div className="text-xs font-semibold text-teal-700">{[student.program, student.section].filter(Boolean).join(' · ')}</div>}</td>
                  <td className="pr-3">
                    {!s && <span className="text-gray-400">Not submitted</span>}
                    {s?.text && <p className="whitespace-pre-wrap max-w-xs">{s.text}</p>}
                    {s?.file && <FileButton path={`/submissions/${s._id}/file`} file={s.file} />}
                  </td>
                  <td className="pr-3">{s ? <>{formatDate(s.submittedAt)}{s.isLate && <span className="ml-1 text-xs font-semibold text-amber-700">LATE</span>}</> : '—'}</td>
                  <td className="pr-3">
                    {s && <input type="number" min={0} max={assignment.totalMarks} step="0.5" className="feham-field !w-20 !py-1" defaultValue={s.marks ?? ''} onChange={(e) => setDrafts({ ...drafts, [s._id]: { ...drafts[s._id], marks: e.target.value } })} />}
                  </td>
                  <td className="pr-3">
                    {s && <textarea rows={1} maxLength={5000} className="feham-field !w-48 !py-1" defaultValue={s.feedback || ''} onChange={(e) => setDrafts({ ...drafts, [s._id]: { ...drafts[s._id], feedback: e.target.value } })} />}
                  </td>
                  <td className="whitespace-nowrap">
                    {s && <button type="button" className="feham-btn text-xs px-3 py-1" onClick={() => grade(s)}>{s.status === 'Graded' ? 'Update' : 'Grade'}</button>}
                    {s && <button type="button" className="ml-2 border rounded text-xs px-3 py-1" disabled={!!checking} title="Text overlap and AI writing review" onClick={() => check(s)}>{checking === s._id ? 'Checking…' : 'Check'}</button>}
                  </td>
                </tr>
                {(checks[s?._id] || s)?.similarityReview && (
                  <tr><td colSpan={6}><SubmissionCheck similarity={(checks[s._id] || s).similarityReview} ai={(checks[s._id] || s).aiReview} /></td></tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SubmitBox({ assignment, onDone }) {
  const [text, setText] = useState(assignment.mySubmission?.text || '');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (!text.trim() && !file) { setMsg('Add a file or some text.'); return; }
    setBusy(true); setMsg('');
    try {
      const fd = new FormData();
      fd.append('text', text);
      if (file) fd.append('file', file);
      await apiJSON(`/assignments/${assignment._id}/submit`, { method: 'POST', body: fd });
      onDone();
    } catch (err) { setMsg(friendlyError(err)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-2 border-t pt-3">
      <ErrorState message={msg} />
      <textarea className="feham-field w-full" rows={3} maxLength={20000} placeholder="Your answer or a note for your teacher" value={text} onChange={(e) => setText(e.target.value)} />
      <input type="file" accept={ACCEPT} className="block text-sm" onChange={(e) => pickFile(e, setFile, setMsg)} />
      <button type="submit" className="feham-btn text-sm px-4 py-2" disabled={busy}>{busy ? 'Submitting…' : assignment.mySubmission ? 'Resubmit' : 'Submit'}</button>
    </form>
  );
}

export function AssignmentsPanel({ courseId, isOwner }) {
  const { data, loading, error, reload } = useData(`/courses/${courseId}/assignments`);
  const [mode, setMode] = useState(null); // 'new' | {edit: a} | {grade: a}
  const [openSubmit, setOpenSubmit] = useState(null);
  const [msg, setMsg] = useState('');
  const items = data?.assignments || [];

  async function remove(a) {
    if (!window.confirm(`Delete "${a.title}" and all of its submissions?`)) return;
    try { await apiJSON(`/assignments/${a._id}`, { method: 'DELETE' }); reload(); } catch (err) { setMsg(friendlyError(err)); }
  }

  return (
    <Section
      title="Assignments"
      action={isOwner && mode !== 'new' && !data?.combined?.archived && (
        <button type="button" className="feham-btn text-sm px-3 py-2" onClick={() => setMode('new')}><Plus className="w-4 h-4" /> New assignment</button>
      )}
    >
      <ErrorState message={msg} />
      {data?.combined && <p className="text-sm mb-3"><span className="mrg-badge">Combined class · {data.combined.code}</span>{data.combined.archived && <span className="text-amber-700 ml-2">Unmerged — kept for records; new work goes in each course.</span>}</p>}
      {mode === 'new' && <AssignmentForm courseId={courseId} combined={data?.combined} onDone={() => { setMode(null); reload(); }} onCancel={() => setMode(null)} />}
      {mode?.edit && <AssignmentForm courseId={courseId} combined={data?.combined} initial={mode.edit} onDone={() => { setMode(null); reload(); }} onCancel={() => setMode(null)} />}
      {mode?.grade && <GradingView assignment={mode.grade} onClose={() => setMode(null)} onChanged={reload} />}
      {loading && <LoadingState text="Loading assignments…" />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState title="No assignments yet">{isOwner ? 'Create an assignment with a deadline and total marks.' : 'Nothing to hand in for this course yet.'}</EmptyState>
      )}
      <div className="space-y-3">
        {items.map((a) => {
          const s = a.mySubmission;
          const overdue = !a.isOpen;
          return (
            <div key={a._id} className="feham-card p-4">
              <div className="flex flex-wrap justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-gray-800">{a.title}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    Due {formatDate(a.dueAt)} · {a.totalMarks} marks · {a.allowLate ? 'late work accepted' : 'no late work'}
                    {isOwner && data?.combined && <span className="ml-1 font-semibold text-teal-700">· {targetText(a, data.combined.groups) || 'for all students'}</span>}
                    {overdue && <span className="ml-1 font-semibold text-red-600">· closed</span>}
                  </p>
                  {a.description && <p className="text-sm text-gray-700 mt-2 whitespace-pre-wrap">{a.description}</p>}
                  {a.attachment && <div className="mt-2"><FileButton path={`/assignments/${a._id}/attachment`} file={a.attachment} label={`Brief: ${a.attachment.originalName}`} /></div>}
                </div>
                {isOwner ? (
                  <div className="flex flex-col items-end gap-2 text-sm">
                    <span className="text-gray-600">{a.submitted}/{data.enrolledCount} submitted · {a.graded} graded{a.late ? ` · ${a.late} late` : ''}</span>
                    <div className="flex gap-3">
                      <button type="button" className="text-blue-700 hover:underline" onClick={() => setMode({ grade: a })}>Submissions{a.pendingGrading ? ` (${a.pendingGrading} to grade)` : ''}</button>
                      <button type="button" className="text-blue-700 hover:underline" onClick={() => setMode({ edit: a })}>Edit</button>
                      <button type="button" className="text-red-600 hover:underline" onClick={() => remove(a)}>Delete</button>
                    </div>
                  </div>
                ) : (
                  <div className="text-sm text-right">
                    {!s && <span className={overdue ? 'text-red-600 font-semibold' : 'text-amber-700 font-semibold'}>{overdue ? 'Missing' : 'Not submitted'}</span>}
                    {s?.status === 'Submitted' && <span className="text-blue-700 font-semibold">Submitted{s.isLate ? ' (late)' : ''}</span>}
                    {s?.status === 'Graded' && <span className="text-green-700 font-semibold">{s.marks}/{a.totalMarks}</span>}
                  </div>
                )}
              </div>
              {!isOwner && s && (
                <div className="mt-3 text-sm bg-gray-50 rounded p-3">
                  <p className="text-gray-500 text-xs">Your submission · {formatDate(s.submittedAt)}{s.isLate ? ' · late' : ''}</p>
                  {s.text && <p className="whitespace-pre-wrap mt-1">{s.text}</p>}
                  {s.file && <div className="mt-1"><FileButton path={`/submissions/${s._id}/file`} file={s.file} /></div>}
                  {s.status === 'Graded' && s.feedback && <p className="mt-2"><strong>Feedback:</strong> {s.feedback}</p>}
                </div>
              )}
              {!isOwner && s?.status !== 'Graded' && (a.isOpen || a.allowLate) && (
                openSubmit === a._id
                  ? <SubmitBox assignment={a} onDone={() => { setOpenSubmit(null); reload(); }} />
                  : <button type="button" className="mt-3 feham-btn text-sm px-3 py-2" onClick={() => setOpenSubmit(a._id)}>{s ? 'Resubmit' : 'Submit work'}</button>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/* ───────────────────────── Announcements ───────────────────────── */

export function AnnouncementsPanel({ courseId, isOwner }) {
  const { data, loading, error, reload } = useData(`/courses/${courseId}/announcements`);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');

  async function post(e) {
    e.preventDefault();
    setMsg('');
    try {
      await apiJSON(`/courses/${courseId}/announcements`, { method: 'POST', body: JSON.stringify({ title: form.title.trim(), body: form.body.trim(), pinned: form.pinned }) });
      setForm(null); reload();
    } catch (err) { setMsg(friendlyError(err)); }
  }
  async function remove(a) {
    if (!window.confirm('Delete this announcement?')) return;
    try { await apiJSON(`/announcements/course/${a._id}`, { method: 'DELETE' }); reload(); } catch (err) { setMsg(friendlyError(err)); }
  }

  return (
    <Section
      title="Announcements"
      action={isOwner && !form && (
        <button type="button" className="feham-btn text-sm px-3 py-2" onClick={() => setForm({ title: '', body: '', pinned: false })}><Megaphone className="w-4 h-4" /> New announcement</button>
      )}
    >
      <ErrorState message={msg} />
      {form && (
        <form onSubmit={post} className="feham-card p-4 mb-4 space-y-3">
          <input className="feham-field w-full" placeholder="Title" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <textarea className="feham-field w-full" rows={4} placeholder="Message to your students" maxLength={10000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
          <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /> Pin to the top</label>
          <div className="flex gap-2">
            <button type="submit" className="feham-btn text-sm px-4 py-2">Post</button>
            <button type="button" className="border px-4 py-2 rounded text-sm" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}
      {loading && <LoadingState text="Loading announcements…" />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {!loading && !error && !data?.announcements?.length && <EmptyState title="No announcements">{isOwner ? 'Post news, reminders or changes for this class.' : 'Nothing posted for this course yet.'}</EmptyState>}
      <div className="space-y-3">
        {(data?.announcements || []).map((a) => (
          <div key={a._id} className="feham-card p-4">
            <div className="flex justify-between gap-3">
              <p className="font-medium text-gray-800">{a.pinned && <Pin className="w-4 h-4 inline mr-1 text-amber-600" />}{a.title}</p>
              {isOwner && <button type="button" className="text-sm text-red-600 hover:underline" onClick={() => remove(a)}>Delete</button>}
            </div>
            <p className="text-xs text-gray-500 mt-1">{a.authorName} · {formatDate(a.createdAt)}</p>
            <p className="text-sm text-gray-700 mt-2 whitespace-pre-wrap">{a.body}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}

/* ───────────────────────── Attendance % ───────────────────────── */

const pctText = (p) => (p == null ? '—' : `${p}%`);

export function AttendanceSummaryPanel({ courseId, isOwner }) {
  const { data, loading, error, reload } = useData(`/courses/${courseId}/attendance/summary`);
  if (loading) return <LoadingState text="Loading attendance…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!isOwner) {
    const me = data.me;
    return (
      <Section title="My attendance">
        <div className={`feham-card p-4 ${me.short ? 'border-red-300 bg-red-50' : ''}`}>
          <p className="text-3xl font-bold text-gray-800">{pctText(me.percent)}</p>
          <p className="text-sm text-gray-600">{me.attended} of {me.held} sessions attended · minimum required {data.threshold}%</p>
          {me.short && <p className="mt-2 text-sm text-red-700 font-semibold flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> Attendance shortage: you are below {data.threshold}%.</p>}
        </div>
      </Section>
    );
  }
  return (
    <Section title={`Attendance percentage (minimum ${data.threshold}%)`}>
      {data.shortCount > 0 && (
        <p className="mb-3 text-sm text-red-700 font-semibold flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> {data.shortCount} student{data.shortCount === 1 ? '' : 's'} below {data.threshold}%</p>
      )}
      {data.students.length === 0 ? <EmptyState title="No students enrolled" /> : (
        <div className="feham-card p-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Student</th><th>Attended</th><th>Percentage</th><th>Status</th></tr></thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s._id} className="border-b">
                  <td className="py-2">{s.name}<div className="text-xs text-gray-400">{s.email}</div></td>
                  <td>{s.attended}/{s.held}</td>
                  <td className="font-semibold">{pctText(s.percent)}</td>
                  <td>{s.short ? <span className="text-red-700 font-semibold">Short</span> : s.percent == null ? <span className="text-gray-400">No sessions</span> : <span className="text-green-700">OK</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
