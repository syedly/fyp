/**
 * Student: My Academic Record (spec v2 Phase 14). Admission, course enrollments, promotions, semester or section
 * changes, standing and graduation, from the university's records; downloadable as PDF. Read-only.
 */
import { useEffect, useState } from 'react';
import { FileDown, ScrollText } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as rec from '../lib/recordsStore';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export default function StudentRecordsPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { rec.myRecord().then(setData).catch((e) => setErr(friendlyError(e))); }, []);
  const s = data?.student;
  return (
    <AppShell kicker="Student" title="My Academic Record" subtitle="Your admission, courses, promotions and graduation as the university has recorded them." links={[{ to: '/student/records', label: 'My Record', icon: <ScrollText className="w-4 h-4" /> }]}>
      <ErrorState message={err} />
      {!data ? !err && <LoadingState /> : (
        <div className="space-y-4">
          <div className="feham-card p-4 flex flex-wrap gap-4 justify-between">
            <div>
              <h3 className="text-lg font-semibold text-[#1e2f4d]">{s.name}</h3>
              <p className="text-sm text-gray-500">{s.registrationNo || 'Registration no. not assigned yet'}</p>
              <p className="text-sm mt-1">{s.program || 'No program'} · {s.section || 'no section'} · semester {s.semester || '—'}{s.totalSemesters ? ` of ${s.totalSemesters}` : ''}</p>
              <p className="text-sm mt-1">Standing: <strong>{s.standing}</strong>{s.graduatedAt ? ` on ${fmtDate(s.graduatedAt)}` : ''}</p>
            </div>
            <button type="button" className="feham-btn self-start" onClick={() => rec.myRecordPdf().catch((e) => setErr(friendlyError(e)))}><FileDown className="w-4 h-4" /> Download PDF</button>
          </div>
          <div className="feham-card p-4">
            <h4 className="font-semibold mb-2 text-[#1e2f4d]">Timeline</h4>
            {data.timeline.length === 0 ? <p className="text-sm text-gray-500">Nothing recorded yet.</p> : (
              <ol className="rec-timeline">
                {data.timeline.map((i, k) => (
                  <li key={k}>
                    <span className="text-xs text-gray-500 whitespace-nowrap">{fmtDate(i.at)}</span>
                    <span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${rec.TYPE_STYLE[i.kind] || ''}`}>{rec.TYPE_LABEL[i.kind] || i.kind}</span>{' '}
                      <span className="text-sm">{i.detail}</span>
                      {i.remarks && <span className="block text-xs text-gray-500">{i.remarks}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="feham-card p-4">
            <h4 className="font-semibold mb-2 text-[#1e2f4d]">Courses ({data.courses.length})</h4>
            {data.courses.length === 0 ? <EmptyState title="No courses yet" /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-gray-500 border-b"><th className="py-1 pr-2">Course</th><th className="pr-2">Semester</th><th className="pr-2">Credits</th><th className="pr-2">Status</th><th>Enrolled</th></tr></thead>
                  <tbody>
                    {data.courses.map((c) => (
                      <tr key={c.enrollmentId} className="border-b last:border-0"><td className="py-1.5 pr-2"><strong>{c.code}</strong> {c.title}</td><td className="pr-2">{c.semester}</td><td className="pr-2">{c.creditHours ?? '—'}</td><td className="pr-2">{c.status}</td><td className="whitespace-nowrap">{fmtDate(c.enrolledAt)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
