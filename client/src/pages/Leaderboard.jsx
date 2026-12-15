import React, { useEffect, useState } from 'react';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav } from '../components/ui';

export default function Leaderboard() {
  const [entries, setEntries] = useState([]);
  const [scope, setScope] = useState('global');
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiJSON('/courses')
      .then(d => {
        setCourses(d.courses || []);
        if (d.courses?.length) setCourseId(d.courses[0]._id);
      })
      .catch(() => setCourses([]));
  }, []);

  function load() {
    if (scope === 'course' && !courseId) { setEntries([]); setLoading(false); return; }
    setLoading(true);
    setError('');
    const query = scope === 'course' ? `scope=course&courseId=${courseId}` : 'scope=global';
    apiJSON(`/leaderboard?${query}`)
      .then(d => setEntries(d.entries || []))
      .catch(e => setError(friendlyError(e)))
      .finally(() => setLoading(false));
  }
  useEffect(load, [scope, courseId]);

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="feham-shell">
      <PageNav title="Leaderboard" />

      <div className="feham-page" data-enter>
        <div className="feham-hero">
          <span className="feham-kicker">Progress</span>
          <h1 className="feham-title">Leaderboard</h1>
          <p className="feham-subtitle">See who is leading by quiz score, streak, and study time.</p>
        </div>

        <div className="feham-tabs mb-5 items-center" role="tablist" aria-label="Leaderboard scope">
          {['global', 'course'].map(s => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={scope === s}
              onClick={() => setScope(s)}
              className="feham-tab"
            >
              {s === 'global' ? 'Global' : 'Course'}
            </button>
          ))}
          {scope === 'course' && courses.length > 0 && (
            <select
              value={courseId}
              onChange={e => setCourseId(e.target.value)}
              className="feham-field !w-auto ml-1"
              aria-label="Course"
            >
              {courses.map(c => <option key={c._id} value={c._id}>{c.title}</option>)}
            </select>
          )}
        </div>

        <ErrorState message={error} onRetry={load} />

        {scope === 'course' && courses.length === 0 ? (
          <EmptyState title="No course yet">Join or create a course to see a course leaderboard.</EmptyState>
        ) : loading ? (
          <LoadingState text="Loading leaderboard…" />
        ) : !error && (
          <div className="space-y-3 max-w-2xl">
            {entries.map((e, i) => (
              <article
                key={e.user?._id || i}
                className={`feham-card p-4 flex items-center gap-4 ${i < 3 ? 'border-l-4 border-blue-400' : ''}`}
              >
                <span className="text-2xl w-8 text-center" aria-hidden="true">{medals[i] || `#${i + 1}`}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-700 truncate">{e.user?.name || 'Unknown'}</p>
                  <p className="text-gray-500 text-sm">{e.streak} day streak · {e.studyMinutes} min</p>
                </div>
                <span className="font-display text-xl font-bold text-blue-700">{e.totalScore}</span>
              </article>
            ))}
            {entries.length === 0 && <EmptyState title="No results yet">Quiz scores will appear here after submissions.</EmptyState>}
          </div>
        )}
      </div>
    </div>
  );
}
