/**
 * Teacher: class performance reports (spec v2 Phase 14). For each class the teacher teaches: every student's
 * attendance, quiz and assignment averages, exam percentage and result, from the stored records; download as PDF,
 * Excel or CSV. The server only serves the teacher's own classes.
 */
import { useEffect, useState } from 'react';
import { ClipboardList, Download, FileText, Wand2 } from 'lucide-react';
import AppShell from '../components/AppShell';
import ExportButtons from '../components/ExportButtons';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as rec from '../lib/recordsStore';

const LINKS = [
  { to: '/teacher/class-reports', label: 'Class reports', icon: <ClipboardList className="w-4 h-4" /> },
  { to: '/teacher/attendance', label: 'Attendance', icon: <FileText className="w-4 h-4" /> },
  { to: '/teacher/ai', label: 'AI Assistant', icon: <Wand2 className="w-4 h-4" /> },
];
const show = (v) => (v == null ? '—' : `${v}%`);
const tone = (v, good = 75, bad = 60) => (v == null ? '' : v >= good ? 'text-emerald-700' : v < bad ? 'text-red-700' : 'text-amber-700');

export default function TeacherClassReportsPage() {
  const [classes, setClasses] = useState(null);
  const [id, setId] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    rec.myClasses().then((d) => { setClasses(d.items); if (d.items[0]) setId(d.items[0]._id); }).catch((e) => setErr(friendlyError(e)));
  }, []);
  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setData(null); setErr('');
    rec.classReport(id).then((d) => live && setData(d)).catch((e) => live && setErr(friendlyError(e)));
    return () => { live = false; };
  }, [id]);
  const download = (type) => rec.classReportFile(id, type).catch((e) => setErr(friendlyError(e)));
  const rows = data?.rows || [];
  const avgOf = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
  return (
    <AppShell kicker="Teacher" title="Class reports" subtitle="Student performance in the classes you teach: attendance, quizzes, assignments, exams and results." links={LINKS}>
      <ErrorState message={err} />
      {!classes ? !err && <LoadingState /> : classes.length === 0 ? <EmptyState title="No classes yet">Classes assigned to you appear here.</EmptyState> : (
        <>
          <div className="flex flex-wrap gap-2 items-end mb-4">
            <label className="text-sm">Class{' '}
              <select className="feham-field mt-1 !w-72" value={id} onChange={(e) => setId(e.target.value)}>
                {classes.map((c) => <option key={c._id} value={c._id}>{c.code} {c.title} · {c.semester}</option>)}
              </select>
            </label>
            <div className="flex-1" />
            <ExportButtons onExport={download} pdf={download} />
          </div>
          {!data ? !err && <LoadingState /> : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <div className="feham-card p-3"><p className="text-xs text-gray-500">Students</p><p className="text-xl font-bold text-[#1e2f4d]">{rows.length}</p></div>
                <div className="feham-card p-3"><p className="text-xs text-gray-500">Average attendance</p><p className={`text-xl font-bold ${tone(avgOf('attendance'), data.threshold, data.threshold)}`}>{show(avgOf('attendance'))}</p></div>
                <div className="feham-card p-3"><p className="text-xs text-gray-500">Below {data.threshold}% attendance</p><p className="text-xl font-bold text-red-700">{rows.filter((r) => r.short).length}</p></div>
                <div className="feham-card p-3"><p className="text-xs text-gray-500">Average exam %</p><p className={`text-xl font-bold ${tone(avgOf('examPercent'))}`}>{show(avgOf('examPercent'))}</p></div>
              </div>
              {rows.length === 0 ? <EmptyState title="No students enrolled yet" /> : (
                <div className="feham-card p-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-gray-500 border-b"><th className="py-1 pr-2">Student</th><th className="pr-2">Section</th><th className="pr-2 text-right">Attendance</th><th className="pr-2 text-right">Quizzes</th><th className="pr-2 text-right">Assignments</th><th className="pr-2 text-right">Exams</th><th>Result</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.studentId} className="border-b last:border-0">
                          <td className="py-1.5 pr-2">{r.name}<div className="text-xs text-gray-400">{r.registrationNo}</div></td>
                          <td className="pr-2">{r.section || '—'}</td>
                          <td className={`pr-2 text-right ${r.short ? 'text-red-700 font-semibold' : ''}`}>{show(r.attendance)}<div className="text-xs text-gray-400">{r.classes} classes</div></td>
                          <td className={`pr-2 text-right ${tone(r.quizAverage)}`}>{show(r.quizAverage)}<div className="text-xs text-gray-400">{r.quizzes} taken</div></td>
                          <td className={`pr-2 text-right ${tone(r.assignmentAverage)}`}>{show(r.assignmentAverage)}<div className="text-xs text-gray-400">{r.assignments} graded</div></td>
                          <td className={`pr-2 text-right ${tone(r.examPercent)}`}>{show(r.examPercent)}</td>
                          <td>{r.result ? `${r.result.grade} (${r.result.percentage}%)` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-gray-500 mt-2 inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Figures come from the attendance registers, graded work and published exam marks; — means nothing is recorded yet.</p>
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
