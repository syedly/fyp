/**
 * Examination office: exam schedule, marks review (return / publish), final results per offering,
 * grading policy and transcripts. Tabs and buttons follow the signed-in admin's exam.* permissions;
 * the server enforces the same rules.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, FileText, RotateCcw, Send } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as academic from '../../lib/academicStore';
import * as ex from '../../lib/examStore';
import ImprovementsTab from '../../components/exams/ImprovementsTab';
import ExamSchedulesTab from '../../components/exams/ExamSchedulesTab';
import TranscriptView from '../../components/exams/TranscriptView';
import {
  AcademicShell, DataTable, EmptyState, ErrorState, Field, FormActions, FormGrid, LoadingState, Modal, PageHead, PrimaryAdd, RowActions, Toast, useFlash,
} from '../../components/admin/AcademicUI';

const STATUS_STYLE = {
  Draft: 'bg-gray-100 text-gray-700',
  Submitted: 'bg-amber-100 text-amber-800',
  Published: 'bg-emerald-100 text-emerald-800',
};
const MarksPill = ({ status }) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLE[status] || ''}`}>{status}</span>;

const toLocalInput = (d) => {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 16);
};

/* ───────── Schedule + marks review ───────── */

function ExamForm({ exam, offerings, onClose, onSaved }) {
  const [form, setForm] = useState(exam
    ? { type: exam.type, title: exam.title, startsAt: toLocalInput(exam.startsAt), durationMinutes: exam.durationMinutes, room: exam.room || '', totalMarks: exam.totalMarks, weightage: exam.weightage, instructions: exam.instructions || '' }
    : { offeringId: '', type: 'Midterm', title: '', startsAt: '', durationMinutes: 90, room: '', totalMarks: 50, weightage: 30, instructions: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try {
      const body = {
        ...form, startsAt: new Date(form.startsAt).toISOString(), durationMinutes: Number(form.durationMinutes),
        totalMarks: Number(form.totalMarks), weightage: Number(form.weightage), title: form.title.trim() || `${form.type} exam`,
      };
      if (exam) await ex.updateExam(exam._id, body);
      else await ex.createExam(body);
      onSaved(exam ? 'Exam updated' : 'Exam scheduled');
    } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }

  return (
    <Modal title={exam ? 'Edit exam' : 'Schedule exam'} subtitle={exam ? exam.course : 'Room and section clashes are checked when you save.'} onClose={onClose} wide>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <FormGrid>
          {!exam && (
            <Field label="Course offering" required className="afac-modal-span">
              <select className="feham-field" value={form.offeringId} onChange={set('offeringId')} required>
                <option value="">Select</option>
                {offerings.map((o) => (
                  <option key={o._id} value={o._id}>
                    {o.offeringId} · {o.catalogCourseId?.code} {o.catalogCourseId?.title} · {(o.sectionIds?.length ? o.sectionIds : [o.sectionId]).filter(Boolean).map((s) => s.name).join(' + ') || 'no section'}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Type" required>
            <select className="feham-field" value={form.type} onChange={set('type')}>{ex.EXAM_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Title"><input className="feham-field" maxLength={150} value={form.title} onChange={set('title')} placeholder={`${form.type} exam`} /></Field>
          <Field label="Date and time" required><input type="datetime-local" className="feham-field" value={form.startsAt} onChange={set('startsAt')} required /></Field>
          <Field label="Duration (minutes)" required><input type="number" min={5} max={600} className="feham-field" value={form.durationMinutes} onChange={set('durationMinutes')} required /></Field>
          <Field label="Room"><input className="feham-field" maxLength={60} value={form.room} onChange={set('room')} /></Field>
          <Field label="Total marks" required><input type="number" min={1} max={1000} className="feham-field" value={form.totalMarks} onChange={set('totalMarks')} required /></Field>
          <Field label="Weightage (% of course)" required><input type="number" min={0} max={100} step="0.5" className="feham-field" value={form.weightage} onChange={set('weightage')} required /></Field>
          <Field label="Instructions" className="afac-modal-span"><textarea className="feham-field" rows={2} maxLength={2000} value={form.instructions} onChange={set('instructions')} /></Field>
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} submitLabel={exam ? 'Save' : 'Schedule'} />
      </form>
    </Modal>
  );
}

function MarksReview({ examId, canReview, canPublish, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => ex.examMarks(examId).then(setData).catch((e) => setErr(friendlyError(e))), [examId]);
  useEffect(() => { load(); }, [load]);

  async function act(fn, msg) {
    setBusy(true); setErr('');
    try { await fn(); onChanged(msg); load(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  const e = data?.exam;
  return (
    <Modal title={e ? `${e.title} — ${e.course}` : 'Marks'} subtitle={e ? `${ex.fmtDateTime(e.startsAt)} · out of ${e.totalMarks} · ${e.weightage}% of course` : ''} onClose={onClose} wide>
      <ErrorState message={err} />
      {!data ? <LoadingState /> : (
        <>
          <div className="flex flex-wrap gap-4 text-sm mb-3 items-center">
            <MarksPill status={e.marksStatus} />
            <span>{data.stats.entered}/{data.stats.students} entered</span>
            <span>{data.stats.absent} absent</span>
            <span>Average {ex.fmtNum(data.stats.average)}</span>
            <span>Highest {ex.fmtNum(data.stats.highest)}</span>
          </div>
          {e.reviewRemarks && <p className="text-sm text-amber-800 mb-3">Last remarks to the teacher: {e.reviewRemarks}</p>}
          <div className="max-h-80 overflow-y-auto border rounded">
            <table className="afac-table w-full">
              <thead className="bg-gray-50 sticky top-0"><tr className="text-left"><th className="p-2">Student</th><th className="p-2">Section</th><th className="p-2 text-right">Marks</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.student._id} className="border-t">
                    <td className="p-2">{r.student.name}<div className="text-xs text-gray-400">{r.student.email}</div></td>
                    <td className="p-2">{r.student.section}</td>
                    <td className="p-2 text-right">{r.absent ? <span className="text-red-600">Absent</span> : r.marks ?? <span className="text-gray-400">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {e.marksStatus === 'Submitted' && (canReview || canPublish) && (
            <div className="mt-4 flex flex-wrap gap-2 items-end">
              {canReview && (
                <>
                  <label className="flex-1 min-w-[220px] text-sm">Remarks for the teacher
                    <input className="feham-field mt-1" maxLength={1000} value={remarks} onChange={(x) => setRemarks(x.target.value)} placeholder="What needs fixing" />
                  </label>
                  <button type="button" className="tdash-btn-ghost" disabled={busy || !remarks.trim()} onClick={() => act(() => ex.returnMarks(examId, remarks.trim()), 'Marks returned to the teacher')}>
                    <RotateCcw className="w-4 h-4" /> Return
                  </button>
                </>
              )}
              {canPublish && (
                <button type="button" className="tdash-btn-primary" disabled={busy} onClick={() => window.confirm('Publish these marks? Students will see them and they will be locked.') && act(() => ex.publishMarks(examId), 'Marks published')}>
                  <Send className="w-4 h-4" /> Publish marks
                </button>
              )}
            </div>
          )}
          {e.marksStatus === 'Draft' && <p className="mt-3 text-sm text-gray-500">Waiting for the teacher to enter and submit marks.</p>}
        </>
      )}
    </Modal>
  );
}

function ScheduleTab({ can, flash }) {
  const [filters, setFilters] = useState({ marksStatus: '', type: '' });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [offerings, setOfferings] = useState([]);
  const [editing, setEditing] = useState(null);
  const [reviewing, setReviewing] = useState(null);
  const canManage = can('exam.schedule.manage');

  const load = useCallback(() => {
    setLoading(true);
    ex.listExams(filters).then((d) => setItems(d.items || [])).catch((e) => setErr(friendlyError(e))).finally(() => setLoading(false));
  }, [filters]);
  useEffect(() => { load(); }, [load]);
  const adding = editing === 'new';
  useEffect(() => { if (adding && !offerings.length) academic.listOfferings({ status: 'open' }).then((d) => setOfferings(d.items || [])).catch((e) => setErr(friendlyError(e))); }, [adding, offerings.length]);

  async function remove(e) {
    if (!window.confirm(`Delete "${e.title}" for ${e.course}?`)) return;
    try { await ex.deleteExam(e._id); flash('Exam deleted'); load(); } catch (x) { flash(friendlyError(x)); }
  }

  return (
    <>
      <div className="flex flex-wrap gap-3 items-end mb-4">
        <label className="text-sm">Marks status
          <select className="feham-field mt-1" value={filters.marksStatus} onChange={(e) => setFilters({ ...filters, marksStatus: e.target.value })}>
            <option value="">All</option><option>Draft</option><option>Submitted</option><option>Published</option>
          </select>
        </label>
        <label className="text-sm">Type
          <select className="feham-field mt-1" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
            <option value="">All</option>{ex.EXAM_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <div className="flex-1" />
        {canManage && <PrimaryAdd label="Schedule exam" onClick={() => setEditing('new')} />}
      </div>
      <ErrorState message={err} onRetry={load} />
      <DataTable
        loading={loading}
        rows={items}
        empty={<EmptyState title="No exams scheduled">Schedule midterms, finals and other assessments for each offering.</EmptyState>}
        columns={[
          { key: 'when', label: 'Date', render: (e) => <span className="whitespace-nowrap">{ex.fmtDateTime(e.startsAt)}<div className="text-xs text-gray-400">{e.durationMinutes} min</div></span> },
          { key: 'course', label: 'Course', render: (e) => <span>{e.course}<div className="text-xs text-gray-400">{e.sections.join(' + ')} · {e.teacher || 'no teacher'}</div></span> },
          { key: 'title', label: 'Exam', render: (e) => <span>{e.title}<div className="text-xs text-gray-400">{e.type} · {e.totalMarks} marks · {e.weightage}%</div></span> },
          { key: 'room', label: 'Room', render: (e) => e.room || '—' },
          { key: 'marks', label: 'Marks', render: (e) => <span><MarksPill status={e.marksStatus} /><div className="text-xs text-gray-400">{e.marksEntered} entered</div></span> },
          {
            key: 'a', label: 'Actions', render: (e) => (
              <RowActions>
                {can('exam.marks.view', 'exam.marks.review', 'exam.results.publish') && <button type="button" className="afac-view" onClick={() => setReviewing(e._id)}>{e.marksStatus === 'Submitted' ? 'Review' : 'Marks'}</button>}
                {canManage && <button type="button" className="afac-view" onClick={() => setEditing(e)}>Edit</button>}
                {canManage && e.marksEntered === 0 && <button type="button" className="tdash-btn-ghost" onClick={() => remove(e)}>Delete</button>}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && <ExamForm exam={editing === 'new' ? null : editing} offerings={offerings} onClose={() => setEditing(null)} onSaved={(m) => { flash(m); setEditing(null); load(); }} />}
      {reviewing && <MarksReview examId={reviewing} canReview={can('exam.marks.review')} canPublish={can('exam.results.publish')} onClose={() => setReviewing(null)} onChanged={(m) => { flash(m); load(); }} />}
    </>
  );
}

/* ───────── Final results ───────── */

function ResultsTab({ can, flash }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => ex.resultsOverview().then((d) => setItems(d.items || [])).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);

  async function open(o) {
    setErr('');
    try { setPreview(await ex.resultsPreview(o._id)); } catch (e) { setErr(friendlyError(e)); }
  }
  async function publish() {
    if (!window.confirm(`Publish final results for ${preview.offering.code}? Students will see their grades.`)) return;
    setBusy(true);
    try {
      const r = await ex.publishResults(preview.offering._id);
      flash(`Results published for ${r.published} students`);
      setPreview(await ex.resultsPreview(preview.offering._id));
      load();
    } catch (e) { flash(friendlyError(e)); } finally { setBusy(false); }
  }

  if (!items) return err ? <ErrorState message={err} onRetry={load} /> : <LoadingState />;
  return (
    <>
      <ErrorState message={err} />
      <DataTable
        rows={items}
        empty={<EmptyState title="No offerings" />}
        columns={[
          { key: 'course', label: 'Offering', render: (o) => <span>{o.course}<div className="text-xs text-gray-400">{o.offeringId} · {o.sections.join(' + ')} · {o.semester}</div></span> },
          { key: 'teacher', label: 'Teacher', render: (o) => o.teacher || '—' },
          { key: 'exams', label: 'Exams', render: (o) => <span>{o.examsPublished}/{o.exams} published<div className={`text-xs ${o.weightTotal === 100 ? 'text-gray-400' : 'text-red-600'}`}>weights {o.weightTotal}%</div></span> },
          { key: 'res', label: 'Result', render: (o) => (o.resultsPublished ? <span className="text-emerald-700 font-semibold">Published ({o.resultsPublished})<div className="text-xs text-gray-400">{ex.fmtDateTime(o.publishedAt)}</div></span> : <span className="text-gray-500">Not published</span>) },
          { key: 'a', label: '', render: (o) => <button type="button" className="afac-view" onClick={() => open(o)}>Open</button> },
        ]}
      />
      {preview && (
        <Modal title={`${preview.offering.code} ${preview.offering.title}`} subtitle={`${preview.offering.offeringId} · ${preview.offering.creditHours} credit hours · exam weights ${preview.weightTotal}%`} onClose={() => setPreview(null)} wide>
          {preview.problems.length > 0 && (
            <ul className="text-sm text-red-700 mb-3 list-disc pl-5">{preview.problems.map((p) => <li key={p}>{p}</li>)}</ul>
          )}
          <div className="max-h-96 overflow-auto border rounded">
            <table className="afac-table w-full">
              <thead className="bg-gray-50 sticky top-0">
                <tr className="text-left">
                  <th className="p-2">Student</th>
                  {preview.exams.map((e) => <th key={e._id} className="p-2 text-right whitespace-nowrap">{e.title}<div className="text-xs font-normal text-gray-400">/{e.totalMarks} · {e.weightage}%</div></th>)}
                  <th className="p-2 text-right">Total %</th><th className="p-2 text-center">Grade</th><th className="p-2 text-right">GP</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.student._id} className="border-t">
                    <td className="p-2">{r.student.name}<div className="text-xs text-gray-400">{r.student.section}</div></td>
                    {r.breakdown.map((b) => <td key={b.examId} className="p-2 text-right">{b.absent ? 'Abs' : b.marks ?? '—'}</td>)}
                    <td className="p-2 text-right font-semibold">{ex.fmtNum(r.percentage)}</td>
                    <td className={`p-2 text-center font-semibold ${r.passed ? '' : 'text-red-600'}`}>{r.grade}</td>
                    <td className="p-2 text-right">{ex.fmtNum(r.gradePoints)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <footer className="afac-modal-foot">
            <span className="text-sm text-gray-500 mr-auto">{preview.publishedCount ? `Currently published for ${preview.publishedCount} students. Publishing again recomputes them.` : 'Not published yet.'}</span>
            {can('exam.results.publish') && (
              <button type="button" className="tdash-btn-primary" disabled={busy || !preview.ready} onClick={publish}>
                <CheckCircle2 className="w-4 h-4" /> {preview.publishedCount ? 'Republish results' : 'Publish results'}
              </button>
            )}
          </footer>
        </Modal>
      )}
    </>
  );
}

/* ───────── Grading policy ───────── */

function GradingTab({ can, flash }) {
  const [scale, setScale] = useState(null);
  const [passing, setPassing] = useState(50);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const editable = can('exam.grading.manage');
  useEffect(() => { ex.getGrading().then((d) => { setScale(d.gradingScale); setPassing(d.passingPercent); }).catch((e) => setErr(friendlyError(e))); }, []);
  const setRow = (i, k, v) => setScale(scale.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function save() {
    setSaving(true); setErr('');
    try {
      const d = await ex.saveGrading({ gradingScale: scale.map((r) => ({ grade: r.grade, minPercent: Number(r.minPercent), gradePoints: Number(r.gradePoints) })), passingPercent: Number(passing) });
      setScale(d.gradingScale); flash(d.note || 'Grading policy saved');
    } catch (e) { setErr(friendlyError(e)); } finally { setSaving(false); }
  }

  if (!scale) return err ? <ErrorState message={err} /> : <LoadingState />;
  return (
    <div className="tdash-card max-w-2xl">
      <ErrorState message={err} />
      <p className="text-sm text-gray-600 mb-3">A course percentage at or above a row's minimum gets that grade. GPA and CGPA are credit-hour weighted averages of grade points.</p>
      <table className="afac-table w-full">
        <thead><tr className="text-left text-gray-500"><th className="py-1">Grade</th><th>Minimum %</th><th>Grade points</th><th /></tr></thead>
        <tbody>
          {scale.map((r, i) => (
            <tr key={i}>
              <td className="py-1 pr-2"><input className="feham-field !py-1" disabled={!editable} maxLength={4} value={r.grade} onChange={(e) => setRow(i, 'grade', e.target.value)} /></td>
              <td className="pr-2"><input type="number" min={0} max={100} step="0.5" className="feham-field !py-1" disabled={!editable} value={r.minPercent} onChange={(e) => setRow(i, 'minPercent', e.target.value)} /></td>
              <td className="pr-2"><input type="number" min={0} max={4} step="0.01" className="feham-field !py-1" disabled={!editable} value={r.gradePoints} onChange={(e) => setRow(i, 'gradePoints', e.target.value)} /></td>
              <td>{editable && scale.length > 2 && <button type="button" className="text-red-600 text-xs" onClick={() => setScale(scale.filter((_, j) => j !== i))}>Remove</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-3 items-end mt-3">
        {editable && <button type="button" className="tdash-btn-ghost" onClick={() => setScale([...scale, { grade: '', minPercent: 0, gradePoints: 0 }])}>Add grade</button>}
        <label className="text-sm">Passing percentage
          <input type="number" min={0} max={100} className="feham-field mt-1 !w-28" disabled={!editable} value={passing} onChange={(e) => setPassing(e.target.value)} />
        </label>
        <div className="flex-1" />
        {editable && <button type="button" className="tdash-btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save policy'}</button>}
      </div>
      {!editable && <p className="text-xs text-gray-500 mt-2">Read only: you need "Grading Policy — Manage" to change it.</p>}
    </div>
  );
}

/* ───────── Transcripts ───────── */

function TranscriptsTab() {
  const [search, setSearch] = useState('');
  const [students, setStudents] = useState([]);
  const [chosen, setChosen] = useState(null);
  const [transcript, setTranscript] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const id = setTimeout(() => ex.searchTranscriptStudents(search).then((d) => setStudents(d.items || [])).catch((e) => setErr(friendlyError(e))), 250);
    return () => clearTimeout(id);
  }, [search]);
  async function pick(s) {
    setChosen(s); setTranscript(null); setErr('');
    try { setTranscript((await ex.transcriptOf(s._id)).transcript); } catch (e) { setErr(friendlyError(e)); }
  }
  return (
    <div className="grid md:grid-cols-[260px_1fr] gap-4">
      <div className="tdash-card">
        <input className="feham-field mb-2" placeholder="Search students" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="max-h-96 overflow-y-auto text-sm">
          {students.map((s) => (
            <li key={s._id}>
              <button type="button" className={`w-full text-left px-2 py-1.5 rounded ${chosen?._id === s._id ? 'bg-teal-50 font-semibold' : 'hover:bg-gray-50'}`} onClick={() => pick(s)}>
                {s.name}<div className="text-xs text-gray-400">{s.email}</div>
              </button>
            </li>
          ))}
          {students.length === 0 && <li className="text-gray-400 px-2">No students found</li>}
        </ul>
      </div>
      <div className="tdash-card">
        <ErrorState message={err} />
        {!chosen && <EmptyState title="Choose a student">Their published results, GPA and CGPA appear here.</EmptyState>}
        {chosen && (
          <>
            <div className="flex justify-between items-center mb-3">
              <h2 className="font-semibold text-[#1e2f4d]">{chosen.name}</h2>
              <button type="button" className="tdash-btn-primary" onClick={() => ex.downloadTranscriptOf(chosen._id, chosen.name).catch((e) => setErr(friendlyError(e)))}>
                <Download className="w-4 h-4" /> PDF
              </button>
            </div>
            {transcript ? <TranscriptView transcript={transcript} /> : <LoadingState />}
          </>
        )}
      </div>
    </div>
  );
}

/* ───────── Page ───────── */

export default function AdminExamsPage() {
  const { can } = useAuth();
  const { toast, flash } = useFlash();
  const tabs = useMemo(() => [
    { key: 'periods', label: 'Exam schedule', show: can('exam.schedule.view', 'exam.schedule.manage') },
    { key: 'schedule', label: 'Papers & marks', show: can('exam.schedule.view', 'exam.schedule.manage', 'exam.marks.view', 'exam.marks.review') },
    { key: 'results', label: 'Final results', show: can('exam.marks.view', 'exam.results.publish') },
    { key: 'improvement', label: 'Improvement', show: can('exam.improvement.view', 'exam.improvement.manage') },
    { key: 'grading', label: 'Grading policy', show: can('exam.grading.manage', 'exam.results.publish', 'exam.marks.view', 'exam.transcripts.view') },
    { key: 'transcripts', label: 'Transcripts', show: can('exam.transcripts.view') },
  ].filter((t) => t.show), [can]);
  const [tab, setTab] = useState(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    return tabs.some((t) => t.key === wanted) ? wanted : tabs[0]?.key;
  });

  return (
    <AcademicShell>
      <PageHead title="Examinations & Results" subtitle="Schedule exams, review and publish marks, publish final results and print transcripts." />
      <Toast message={toast} />
      <div className="feham-tabs mb-4" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className="feham-tab" onClick={() => setTab(t.key)}>
            {t.key === 'transcripts' && <FileText className="w-4 h-4 inline mr-1" />}{t.label}
          </button>
        ))}
      </div>
      {tab === 'periods' && <ExamSchedulesTab can={can} flash={flash} />}
      {tab === 'schedule' && <ScheduleTab can={can} flash={flash} />}
      {tab === 'results' && <ResultsTab can={can} flash={flash} />}
      {tab === 'improvement' && <ImprovementsTab can={can} flash={flash} />}
      {tab === 'grading' && <GradingTab can={can} flash={flash} />}
      {tab === 'transcripts' && <TranscriptsTab />}
    </AcademicShell>
  );
}
