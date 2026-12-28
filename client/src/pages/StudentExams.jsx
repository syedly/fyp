/**
 * Student: exam schedule of enrolled offerings, published marks and results (GPA / CGPA), and the transcript
 * with a PDF download. The server only returns the student's own data and only published marks.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Download, GraduationCap } from 'lucide-react';
import AppShell from '../components/AppShell';
import ExamScheduleList from '../components/exams/ExamScheduleList';
import TranscriptView from '../components/exams/TranscriptView';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ex from '../lib/examStore';
import * as es from '../lib/examScheduleStore';

function ExamTable({ rows }) {
  return (
    <div className="feham-card p-4 overflow-x-auto mb-6">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Date and time</th><th>Course</th><th>Exam</th><th>Room</th><th>Marks</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e._id} className="border-b">
              <td className="py-2 whitespace-nowrap">{ex.fmtDateTime(e.startsAt)}<div className="text-xs text-gray-400">{e.durationMinutes} min</div></td>
              <td>{e.course}<div className="text-xs text-gray-400">{e.teacher}</div></td>
              <td>{e.title}<div className="text-xs text-gray-400">{e.type} · {e.weightage}%</div>{e.instructions && <div className="text-xs text-gray-500 mt-1">{e.instructions}</div>}</td>
              <td>{e.room || '—'}</td>
              <td>{e.totalMarks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Schedule() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { ex.studentSchedule().then((d) => setItems(d.items || [])).catch((e) => setErr(friendlyError(e))); }, []);
  if (err) return <ErrorState message={err} />;
  if (!items) return <LoadingState />;
  const now = Date.now();
  const upcoming = items.filter((e) => new Date(e.endsAt).getTime() >= now);
  const past = items.filter((e) => new Date(e.endsAt).getTime() < now);

  return (
    <>
      <ExamScheduleList title="Exam periods for your class" />
      <h3 className="font-display font-bold text-lg text-gray-700 mb-2">Upcoming</h3>
      {upcoming.length ? <ExamTable rows={upcoming} /> : <EmptyState title="No upcoming exams" />}
      {past.length > 0 && (<><h3 className="font-display font-bold text-lg text-gray-700 mb-2 mt-4">Past</h3><ExamTable rows={past} /></>)}
    </>
  );
}

function Results() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { ex.studentResults().then(setData).catch((e) => setErr(friendlyError(e))); }, []);
  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <div className="feham-stat"><p className="feham-stat-value">{ex.fmtNum(data.cgpa)}</p><p className="feham-stat-label">CGPA</p></div>
        <div className="feham-stat"><p className="feham-stat-value">{data.creditsEarned}</p><p className="feham-stat-label">Credits earned</p></div>
        {data.semesters.slice(-2).map((s) => (
          <div key={s.name} className="feham-stat"><p className="feham-stat-value">{ex.fmtNum(s.gpa)}</p><p className="feham-stat-label">GPA {s.name}</p></div>
        ))}
      </div>
      {data.courses.length === 0 && <EmptyState title="No courses yet" />}
      <div className="space-y-3">
        {data.courses.map((c) => (
          <div key={c.offeringId} className="feham-card p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <p className="font-medium text-gray-800">{c.code} {c.title}</p>
                <p className="text-xs text-gray-500">{c.semester} · {c.creditHours} credit hours · {c.teacher}</p>
              </div>
              {c.result ? (
                <div className="text-right">
                  <p className={`text-2xl font-bold ${c.result.passed ? 'text-[#1e2f4d]' : 'text-red-600'}`}>{c.result.grade}</p>
                  <p className="text-xs text-gray-500">{ex.fmtNum(c.result.percentage, 1)}% · {ex.fmtNum(c.result.gradePoints)} GP</p>
                </div>
              ) : <span className="text-sm text-gray-500">Result not published</span>}
            </div>
            {c.exams.length > 0 ? (
              <table className="w-full text-sm mt-3">
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-1">Exam</th><th className="text-right">Marks</th><th className="text-right">Weight</th></tr></thead>
                <tbody>
                  {c.exams.map((e) => (
                    <tr key={e._id} className="border-b">
                      <td className="py-1">{e.title} <span className="text-xs text-gray-400">{e.type}</span></td>
                      <td className="text-right">{e.absent ? <span className="text-red-600">Absent</span> : `${e.marks ?? '—'} / ${e.totalMarks}`}</td>
                      <td className="text-right">{e.weightage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-sm text-gray-400 mt-2">No published marks yet.</p>}
          </div>
        ))}
      </div>
    </>
  );
}

function Transcript() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { ex.myTranscript().then((d) => setData(d.transcript)).catch((e) => setErr(friendlyError(e))); }, []);
  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  return (
    <div className="feham-card p-4">
      <div className="flex justify-between items-center mb-3">
        <h3 className="font-display font-bold text-lg text-gray-700">Transcript</h3>
        <button type="button" className="feham-btn text-sm px-3 py-2" onClick={() => ex.downloadMyTranscript().catch((e) => setErr(friendlyError(e)))}>
          <Download className="w-4 h-4" /> Download PDF
        </button>
      </div>
      <TranscriptView transcript={data} />
    </div>
  );
}

const REQ_STYLE = { Pending: 'bg-amber-100 text-amber-800', Approved: 'bg-emerald-100 text-emerald-800', Rejected: 'bg-red-100 text-red-700', Completed: 'bg-sky-100 text-sky-800', Cancelled: 'bg-gray-100 text-gray-700' };

/** Improvement exams: pick a passed subject, the Examination office approves, then the new result is recorded next to the original. */
function Improvement() {
  const [data, setData] = useState(null);
  const [mine, setMine] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => Promise.all([es.improvementEligible(), es.myImprovements()]).then(([e, m]) => { setData(e); setMine(m.items); }).catch((e) => setErr(friendlyError(e)));
  useEffect(() => { load(); }, []);
  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  const act = async (fn, ok) => { setErr(''); try { await fn(); setMsg(ok); await load(); } catch (e) { setErr(friendlyError(e)); } };
  return (
    <>
      {msg && <p className="text-sm text-emerald-700 mb-2">{msg}</p>}
      <div className="feham-card p-4 mb-6">
        <h3 className="font-display font-bold text-lg text-gray-700 mb-1">Improve a subject</h3>
        <p className="text-xs text-gray-500 mb-3">
          {data.schedule ? <>Improvement exams: <strong>{data.schedule.title}</strong> ({String(data.schedule.startDate).slice(0, 10)} to {String(data.schedule.endDate).slice(0, 10)}). </> : 'No improvement exam is scheduled for you right now. '}
          You can improve a passed subject graded below {data.policy.maxEligibleGradePoints} grade points, up to {data.policy.maxAttempts} time(s) per subject. Your original result is always kept;
          {data.policy.resultPolicy === 'latest' ? ' the latest attempt counts.' : ' the best attempt counts.'}
        </p>
        {!data.items.length ? <EmptyState title="No published results yet" /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Subject</th><th>Grade</th><th>Attempts</th><th /></tr></thead>
            <tbody>{data.items.map((i) => (
              <tr key={i.resultId} className="border-b">
                <td className="py-2">{i.code} · {i.title}</td><td>{i.grade} ({i.gradePoints})</td><td>{i.attemptsUsed}/{data.policy.maxAttempts}</td>
                <td className="text-right">
                  {i.eligible ? <button type="button" className="feham-btn text-xs px-3 py-1.5" onClick={() => act(() => es.requestImprovement(i.resultId), 'Request sent to the Examination office')}>Request improvement</button>
                    : <span className="text-xs text-gray-500">{i.reason}</span>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      <h3 className="font-display font-bold text-lg text-gray-700 mb-2">My improvement requests</h3>
      {!mine.length ? <EmptyState title="No requests yet" /> : (
        <div className="feham-card p-4 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Subject</th><th>Original</th><th>Exam</th><th>Status</th><th>New result</th><th /></tr></thead>
          <tbody>{mine.map((m) => (
            <tr key={m._id} className="border-b">
              <td className="py-2">{m.courseCode} · {m.courseTitle}<div className="text-xs text-gray-400">Attempt {m.attemptNo}</div></td>
              <td>{m.original?.grade} ({m.original?.percentage}%)</td>
              <td>{m.scheduleId?.title}<div className="text-xs text-gray-400">{m.improvementSessionId?.name}</div></td>
              <td><span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${REQ_STYLE[m.status] || ''}`}>{m.status}</span>{m.decisionReason && <div className="text-xs text-gray-500">{m.decisionReason}</div>}</td>
              <td>{m.result?.grade ? <>{m.result.grade} ({m.result.percentage}%)<div className="text-xs text-gray-500">{m.finalStatus === 'Improved' ? 'Improved' : 'Not improved'}</div></> : '—'}</td>
              <td>{m.status === 'Pending' && <button type="button" className="text-xs underline" onClick={() => act(() => es.withdrawImprovement(m._id), 'Request withdrawn')}>Withdraw</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

const TABS = [['schedule', 'Exam schedule'], ['results', 'Results & GPA'], ['improvement', 'Improvement'], ['transcript', 'Transcript']];

export default function StudentExamsPage() {
  const [params, setParams] = useSearchParams();
  // ?view= (not ?tab=): this screen is a tab of the Academics hub, which owns ?tab.
  const tab = TABS.some(([k]) => k === params.get('view')) ? params.get('view') : 'schedule';
  const pick = (k) => setParams((p) => { const n = new URLSearchParams(p); if (k === 'schedule') n.delete('view'); else n.set('view', k); return n; });
  return (
    <AppShell
      kicker="Student"
      title="Exams & Results"
      subtitle="Your exam timetable, published marks, grades and transcript."
      links={[
        { to: '/student/exams', label: 'Exam schedule', icon: <CalendarClock className="w-4 h-4" /> },
        { to: '/student/academics?tab=exams&view=results', label: 'Results', icon: <GraduationCap className="w-4 h-4" /> },
      ]}
    >
      <div className="feham-tabs mb-5" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => pick(k)}>{label}</button>
        ))}
      </div>
      {tab === 'schedule' && <Schedule />}
      {tab === 'results' && <Results />}
      {tab === 'improvement' && <Improvement />}
      {tab === 'transcript' && <Transcript />}
    </AppShell>
  );
}
