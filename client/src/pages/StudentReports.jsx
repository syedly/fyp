/**
 * Student: My Reports (spec v2 Phase 13). The records come straight from the database (attendance, quizzes,
 * assignments, exams, GPA / CGPA); a plain analysis is always shown, and the AI analysis is generated on request
 * from those same records only. Subjects the AI names that are not on the record are removed by the server.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, Sparkles, ThumbsUp, TrendingUp } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ai from '../lib/aiStore';

const show = (v, unit = '%') => (v === null || v === undefined ? '—' : `${v}${unit}`);
const tone = (v, good = 75, bad = 60) => (v == null ? '' : v >= good ? 'text-emerald-700' : v < bad ? 'text-red-700' : 'text-amber-700');

function Analysis({ strengths, improvements }) {
  return (
    <div className="grid md:grid-cols-2 gap-3">
      <div className="feham-card p-4">
        <h4 className="font-semibold text-emerald-800 flex items-center gap-2 mb-2"><ThumbsUp className="w-4 h-4" /> Strong subjects</h4>
        {strengths.length ? <ul className="space-y-1 text-sm">{strengths.map((s, i) => <li key={i}><strong>{s.subject}</strong> — {s.reason}</li>)}</ul> : <p className="text-sm text-gray-500">None stand out yet.</p>}
      </div>
      <div className="feham-card p-4">
        <h4 className="font-semibold text-red-800 flex items-center gap-2 mb-2"><AlertTriangle className="w-4 h-4" /> Need more attention</h4>
        {improvements.length ? (
          <ul className="space-y-2 text-sm">
            {improvements.map((s, i) => (
              <li key={i}><strong>{s.subject}</strong>{s.reason ? ` — ${s.reason}` : ''}
                {s.actions?.length > 0 && <ul className="list-disc ml-5 text-gray-600">{s.actions.map((a, k) => <li key={k}>{a}</li>)}</ul>}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-gray-500">Nothing is below the mark. Keep it up.</p>}
      </div>
    </div>
  );
}

export default function StudentReportsPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => ai.myReport().then(setData).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  async function generate() {
    setBusy(true); setErr('');
    try {
      const r = await ai.generateMyReport();
      setData((d) => ({ ...d, record: r.record, basic: r.basic, latest: { analysis: r.analysis, createdAt: r.createdAt, model: r.model } }));
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  const rec = data?.record;
  const a = data?.latest?.analysis;
  return (
    <AppShell kicker="Student" title="My Reports" subtitle="Your academic progress from your real records, with an optional AI analysis and suggestions." links={[{ to: '/student/reports', label: 'My Reports', icon: <BarChart3 className="w-4 h-4" /> }]}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
            {[['CGPA', show(rec.cgpa, ''), ''], ['Latest GPA', show(rec.gpa, ''), ''], ['Attendance', show(rec.attendance.percent), tone(rec.attendance.percent, rec.attendance.threshold, rec.attendance.threshold)],
              ['Quiz average', show(rec.quizAverage), tone(rec.quizAverage)], ['Assignment average', show(rec.assignmentAverage), tone(rec.assignmentAverage)]].map(([k, v, c]) => (
              <div key={k} className="feham-stat"><p className={`feham-stat-value ${c}`}>{v}</p><p className="feham-stat-label">{k}</p></div>
            ))}
          </div>
          {rec.subjects.length === 0 ? <EmptyState title="No courses on your record yet">Your report appears once you are enrolled in courses.</EmptyState> : (
            <>
              <div className="feham-card p-4 mb-4 overflow-x-auto">
                <h3 className="font-semibold text-[#1e2f4d] mb-2">Subjects</h3>
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Subject</th><th>Semester</th><th className="text-right">Attendance</th><th className="text-right">Quizzes</th><th className="text-right">Assignments</th><th className="text-right">Exams</th><th className="text-right">Result</th></tr></thead>
                  <tbody>
                    {rec.subjects.map((s) => (
                      <tr key={s.offeringId} className="border-b last:border-0">
                        <td className="py-2"><strong>{s.code}</strong> {s.subject}</td>
                        <td className="whitespace-nowrap">{s.semester}</td>
                        <td className={`text-right ${s.short ? 'text-red-700 font-semibold' : ''}`}>{show(s.attendance)}</td>
                        <td className={`text-right ${tone(s.quizAverage)}`}>{show(s.quizAverage)}{s.quizzes ? <small className="text-gray-400"> ({s.quizzes})</small> : null}</td>
                        <td className={`text-right ${tone(s.assignmentAverage)}`}>{show(s.assignmentAverage)}{s.assignments ? <small className="text-gray-400"> ({s.assignments})</small> : null}</td>
                        <td className={`text-right ${tone(s.examPercent)}`}>{show(s.examPercent)}</td>
                        <td className="text-right">{s.result ? `${s.result.grade} (${s.result.percentage}%)` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rec.semesters.length > 0 && <p className="text-xs text-gray-500 mt-2">Semester progress: {rec.semesters.map((s) => `${s.name} GPA ${s.gpa ?? '—'}`).join(' → ')}</p>}
              </div>
              <h3 className="font-display font-bold text-lg text-gray-700 mb-2 flex items-center gap-2"><TrendingUp className="w-5 h-5" /> At a glance</h3>
              <div className="mb-6"><Analysis strengths={data.basic.strengths} improvements={data.basic.improvements} /></div>

              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h3 className="font-display font-bold text-lg text-gray-700 flex items-center gap-2"><span className="feham-ai-mark" aria-hidden="true"><img src="/feham-ai-bot-face.png" alt="" width={28} height={28} /></span> AI analysis</h3>
                {data.aiAllowed && <button type="button" className="feham-btn" disabled={busy} onClick={generate}><Sparkles className="w-4 h-4" /> {busy ? 'Analysing…' : a ? 'Analyse again' : 'Generate AI analysis'}</button>}
              </div>
              {!data.aiAllowed && <p className="feham-alert mb-4">The AI analysis is turned off for students by the university. The report above is still up to date.</p>}
              {a ? (
                <div className="space-y-3 mb-6">
                  <div className="feham-card p-4 text-sm space-y-2">
                    <p>{a.summary}</p>
                    {a.attendance && <p><strong>Attendance:</strong> {a.attendance}</p>}
                    {a.progress && <p><strong>Progress:</strong> {a.progress}</p>}
                  </div>
                  <Analysis strengths={a.strengths} improvements={a.improvements} />
                  {a.suggestions?.length > 0 && (
                    <div className="feham-card p-4"><h4 className="font-semibold mb-1">Suggestions</h4><ul className="list-disc ml-5 text-sm space-y-1">{a.suggestions.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
                  )}
                  <p className="text-xs text-gray-500">Written by AI ({data.latest.model || 'Gemini'}) on {new Date(data.latest.createdAt).toLocaleString()} from the records above only{a.droppedUnknownSubjects ? `; ${a.droppedUnknownSubjects} statement(s) about subjects not on your record were removed` : ''}. AI can make mistakes; your marks and attendance above are the official figures.</p>
                </div>
              ) : data.aiAllowed && <p className="text-sm text-gray-500 mb-6">No AI analysis yet. It reads only the figures above and suggests how to improve.</p>}
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
