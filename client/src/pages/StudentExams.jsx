/**
 * Student: exam schedule of enrolled offerings, published marks and results (GPA / CGPA), and the transcript
 * with a PDF download. The server only returns the student's own data and only published marks.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Download, GraduationCap } from 'lucide-react';
import AppShell from '../components/AppShell';
import TranscriptView from '../components/exams/TranscriptView';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ex from '../lib/examStore';

function Schedule() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { ex.studentSchedule().then((d) => setItems(d.items || [])).catch((e) => setErr(friendlyError(e))); }, []);
  if (err) return <ErrorState message={err} />;
  if (!items) return <LoadingState />;
  const now = Date.now();
  const upcoming = items.filter((e) => new Date(e.endsAt).getTime() >= now);
  const past = items.filter((e) => new Date(e.endsAt).getTime() < now);
  const Table = ({ rows }) => (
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
  return (
    <>
      <h3 className="font-display font-bold text-lg text-gray-700 mb-2">Upcoming</h3>
      {upcoming.length ? <Table rows={upcoming} /> : <EmptyState title="No upcoming exams" />}
      {past.length > 0 && (<><h3 className="font-display font-bold text-lg text-gray-700 mb-2 mt-4">Past</h3><Table rows={past} /></>)}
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

const TABS = [['schedule', 'Exam schedule'], ['results', 'Results & GPA'], ['transcript', 'Transcript']];

export default function StudentExamsPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'schedule';
  return (
    <AppShell
      kicker="Student"
      title="Exams & Results"
      subtitle="Your exam timetable, published marks, grades and transcript."
      links={[
        { to: '/student/exams', label: 'Exam schedule', icon: <CalendarClock className="w-4 h-4" /> },
        { to: '/student/exams?tab=results', label: 'Results', icon: <GraduationCap className="w-4 h-4" /> },
      ]}
    >
      <div className="feham-tabs mb-5" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setParams(k === 'schedule' ? {} : { tab: k })}>{label}</button>
        ))}
      </div>
      {tab === 'schedule' && <Schedule />}
      {tab === 'results' && <Results />}
      {tab === 'transcript' && <Transcript />}
    </AppShell>
  );
}
