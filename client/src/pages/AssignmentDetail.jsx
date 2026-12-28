import { useCallback, useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import { ErrorState, LoadingState, PageNav } from '../components/ui';

/**
 * /assignments/:id — a direct link to one assignment. Everything about it (the brief, submitting, the submissions list
 * and marking) is in the Assignments tab of its course, so the link opens that tab. The server decides who may see it.
 */
export default function AssignmentDetail() {
  const { id } = useParams();
  const [courseId, setCourseId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    apiJSON(`/assignments/${id}`)
      .then((d) => setCourseId(String(d.assignment.courseId)))
      .catch((err) => setError(friendlyError(err)));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (courseId) return <Navigate to={`/courses/${courseId}?tab=assignments`} replace />;
  return (
    <div className="feham-shell">
      <PageNav back="/dashboard" backLabel="Dashboard" />
      <div className="feham-page max-w-xl">
        {error ? <ErrorState message={error} onRetry={load} /> : <LoadingState text="Opening the assignment…" />}
      </div>
    </div>
  );
}
