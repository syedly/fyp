/**
 * Teacher: exams of the offerings allocated to them. Enter marks (or absent) once the exam has started,
 * save a draft, then submit to the Examination office. Submitted marks are locked unless the office returns them.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Save, Send } from 'lucide-react';
import ExamScheduleList from '../components/exams/ExamScheduleList';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ex from '../lib/examStore';

const STATUS_TEXT = {
  Draft: 'Draft — not yet submitted',
  Submitted: 'Submitted — waiting for the Examination office',
  Published: 'Published — students can see these marks',
};

function MarksSheet({ examId, onChanged }) {
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setErr('');
    ex.teacherMarks(examId).then((d) => {
      setData(d);
      setRows(d.rows.map((r) => ({ studentId: r.student._id, name: r.student.name, email: r.student.email, section: r.student.section, marks: r.marks ?? '', absent: r.absent })));
    }).catch((e) => setErr(friendlyError(e)));
  }, [examId]);
  useEffect(() => { load(); }, [load]);

  const setRow = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save(submit) {
    if (submit && !window.confirm('Submit these marks to the Examination office? You will not be able to change them unless they are returned.')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await ex.saveTeacherMarks(examId, rows.map((r) => ({ studentId: r.studentId, absent: !!r.absent, marks: r.absent || r.marks === '' ? null : Number(r.marks) })), submit);
      setMsg(submit ? 'Marks submitted.' : 'Draft saved.');
      load(); onChanged();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  if (!data) return err ? <ErrorState message={err} /> : <LoadingState text="Loading marks…" />;
  const e = data.exam;
  const filled = rows.filter((r) => r.absent || r.marks !== '').length;
  return (
    <div className="tdash-card">
      <div className="flex flex-wrap justify-between gap-2 mb-3">
        <div>
          <h2 className="font-semibold text-[#1e2f4d]">{e.title} — {e.course}</h2>
          <p className="text-xs text-gray-500">{ex.fmtDateTime(e.startsAt)} · {e.room || 'no room'} · out of {e.totalMarks} · {e.weightage}% of the course · {e.sections.join(' + ')}</p>
        </div>
        <span className="text-sm text-gray-600">{STATUS_TEXT[e.marksStatus]}</span>
      </div>
      {e.reviewRemarks && e.marksStatus === 'Draft' && <p className="mb-3 text-sm text-amber-800 bg-amber-50 rounded p-2">Returned by the Examination office: {e.reviewRemarks}</p>}
      {!data.canEdit && e.marksStatus === 'Draft' && <p className="mb-3 text-sm text-gray-600">You can enter marks once the exam has started.</p>}
      <ErrorState message={err} />
      {msg && <p className="text-sm text-emerald-700 mb-2">{msg}</p>}
      {rows.length === 0 ? <EmptyState title="No students enrolled in this offering" /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Student</th><th>Section</th><th className="w-32">Marks / {e.totalMarks}</th><th className="w-24">Absent</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.studentId} className="border-b">
                  <td className="py-2">{r.name}<div className="text-xs text-gray-400">{r.email}</div></td>
                  <td>{r.section}</td>
                  <td>
                    <input type="number" min={0} max={e.totalMarks} step="0.25" className="feham-field !py-1 !w-28" disabled={!data.canEdit || r.absent}
                      value={r.absent ? '' : r.marks} onChange={(x) => setRow(i, { marks: x.target.value })} aria-label={`Marks for ${r.name}`} />
                  </td>
                  <td><input type="checkbox" disabled={!data.canEdit} checked={!!r.absent} onChange={(x) => setRow(i, { absent: x.target.checked })} aria-label={`${r.name} absent`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.canEdit && rows.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-4 items-center">
          <span className="text-sm text-gray-500 mr-auto">{filled}/{rows.length} filled</span>
          <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => save(false)}><Save className="w-4 h-4" /> Save draft</button>
          <button type="button" className="tdash-btn-primary" disabled={busy || filled < rows.length} onClick={() => save(true)}><Send className="w-4 h-4" /> Submit marks</button>
        </div>
      )}
      {e.marksStatus === 'Published' && <p className="mt-3 text-sm text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> Published {ex.fmtDateTime(e.publishedAt)}</p>}
    </div>
  );
}

export default function TeacherExamsPage() {
  const { courses } = useTeacherCourses();
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const load = useCallback(() => ex.teacherExams().then((d) => setItems(d.items || [])).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);

  const { upcoming, toMark } = useMemo(() => {
    const now = Date.now();
    return {
      upcoming: (items || []).filter((e) => new Date(e.startsAt).getTime() > now),
      toMark: (items || []).filter((e) => new Date(e.startsAt).getTime() <= now && e.marksStatus === 'Draft'),
    };
  }, [items]);

  return (
    <TeacherDashLayout courses={courses}>
      <div className="tdash-page-head">
        <div>
          <h1 className="tdash-page-title">Exams & Marks</h1>
          <p className="tdash-lead">Exams scheduled by the Examination office for your allocated offerings. Enter marks, then submit them for review.</p>
        </div>
      </div>
      <ExamScheduleList title="Exam periods for your classes" />
      <ErrorState message={err} onRetry={load} />
      {!items ? <LoadingState /> : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-4">
            <div className="tdash-card"><p className="text-xs text-gray-500">Upcoming exams</p><p className="text-2xl font-bold">{upcoming.length}</p></div>
            <div className="tdash-card"><p className="text-xs text-gray-500">Marks to enter</p><p className="text-2xl font-bold text-amber-700">{toMark.length}</p></div>
            <div className="tdash-card"><p className="text-xs text-gray-500">Published</p><p className="text-2xl font-bold text-emerald-700">{items.filter((e) => e.marksStatus === 'Published').length}</p></div>
          </div>
          {items.length === 0 ? <EmptyState title="No exams yet">When the Examination office schedules exams for your offerings, they appear here.</EmptyState> : (
            <div className="tdash-card overflow-x-auto mb-4">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Date</th><th>Course</th><th>Exam</th><th>Room</th><th>Marks</th><th /></tr></thead>
                <tbody>
                  {items.map((e) => (
                    <tr key={e._id} className={`border-b ${open === e._id ? 'bg-teal-50' : ''}`}>
                      <td className="py-2 whitespace-nowrap">{ex.fmtDateTime(e.startsAt)}</td>
                      <td>{e.course}<div className="text-xs text-gray-400">{e.sections.join(' + ')}</div></td>
                      <td>{e.title}<div className="text-xs text-gray-400">{e.type} · {e.totalMarks} marks · {e.weightage}%</div></td>
                      <td>{e.room || '—'}</td>
                      <td>{e.marksStatus}{e.reviewRemarks && e.marksStatus === 'Draft' ? <div className="text-xs text-amber-700">returned</div> : null}</td>
                      <td><button type="button" className="tdash-btn-ghost" onClick={() => setOpen(open === e._id ? null : e._id)}>{open === e._id ? 'Close' : 'Marks'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {open && <MarksSheet key={open} examId={open} onChanged={load} />}
        </>
      )}
    </TeacherDashLayout>
  );
}
