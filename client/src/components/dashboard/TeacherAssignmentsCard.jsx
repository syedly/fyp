/** Teacher dashboard: the official course assignments made by the academic office (read-only). */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../ui';
import { fetchMyAssignments, ordinal } from '../../lib/teacherAssignmentStore';

export default function TeacherAssignmentsCard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  function load() {
    setError('');
    fetchMyAssignments().then(setData).catch((e) => setError(e.message));
  }
  useEffect(load, []);

  return (
    <section className="tdash-card tasg-mine" aria-label="My course assignments">
      <div className="tdash-card-head">
        <h2>My course assignments</h2>
        {data && (
          <span className="tdash-muted text-sm">
            {data.items.length} course(s) · {data.totalCreditHours} / {data.limit} credit hours
          </span>
        )}
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !data && <LoadingState text="Loading assignments…" />}
      {data && !data.items.length && (
        <EmptyState title="No assignments yet">Courses the academic office assigns to you appear here.</EmptyState>
      )}
      {data && data.items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="afac-table w-full tasg-mine-table">
            <thead>
              <tr>
                <th>Course</th><th>Program</th><th>Semester</th><th>Section</th><th>Role</th><th className="text-right">Credit hours</th><th aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a._id}>
                  <td><strong>{a.code}</strong> {a.title}<span className="tdash-muted text-xs block">{a.term}</span></td>
                  <td>{a.program}</td>
                  <td>{a.semesterNumber ? ordinal(a.semesterNumber) : '—'}</td>
                  <td>{a.section || '—'}</td>
                  <td>{a.role}</td>
                  <td className="text-right">{a.credits.total} <span className="tdash-muted text-xs">({a.credits.theory}+{a.credits.practical})</span></td>
                  <td>{a.lmsCourseId ? <Link className="tdash-pill teal" to={`/courses/${a.lmsCourseId}`}>Open</Link> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tdash-muted text-xs mt-2">Assigned by the academic office; ask the office to change an assignment.</p>
    </section>
  );
}
