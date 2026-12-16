/** Attendance across the university: students below the threshold, per course. */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AcademicShell, DataTable, PageHead } from '../../components/admin/AcademicUI';
import { ErrorState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';

export default function AdminAttendancePage() {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(() => ums.attendanceShortage().then(setData).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  const rows = (data?.items || []).filter((r) => !q || `${r.student?.name} ${r.student?.email} ${r.course} ${r.teacher}`.toLowerCase().includes(q.toLowerCase())).map((r, i) => ({ ...r, _id: `${r.offeringId}-${r.student?._id}-${i}` }));
  const columns = [
    { key: 'student', label: 'Student', render: (r) => <span>{r.student?.name}<span className="block text-xs text-gray-500">{r.student?.email}</span></span> },
    { key: 'course', label: 'Course', render: (r) => <span>{r.course}<span className="block text-xs text-gray-500">{r.offeringId}</span></span> },
    { key: 'teacher', label: 'Teacher' },
    { key: 'held', label: 'Held' },
    { key: 'attended', label: 'Attended' },
    { key: 'percent', label: 'Attendance', render: (r) => <span className="text-red-700 font-semibold">{r.percent}%</span> },
  ];
  return (
    <AcademicShell>
      <PageHead title="Attendance" subtitle={data ? `${rows.length} student-course pair(s) below the ${data.threshold}% threshold (change it in System Settings).` : 'Students below the attendance threshold.'}
        actions={<Link className="tdash-btn-ghost" to="/admin/reports?tab=students">Student report</Link>} />
      <input className="feham-field max-w-xs mb-3" placeholder="Filter by student, course or teacher" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorState message={err} onRetry={load} />
      <DataTable columns={columns} rows={rows} loading={!data && !err} />
    </AcademicShell>
  );
}
