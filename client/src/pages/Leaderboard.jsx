import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';

export default function Leaderboard() {
  const [entries, setEntries] = useState([]);
  const [scope, setScope] = useState('global');
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // The user's own courses (teacher: taught, student: enrolled) for the course filter.
  useEffect(() => {
    apiJSON('/courses')
      .then(d => {
        setCourses(d.courses);
        if (d.courses.length) setCourseId(d.courses[0]._id);
      })
      .catch(() => setCourses([]));
  }, []);

  function load() {
    if (scope === 'course' && !courseId) { setEntries([]); setLoading(false); return; }
    setLoading(true);
    setError('');
    const query = scope === 'course' ? `scope=course&courseId=${courseId}` : 'scope=global';
    apiJSON(`/leaderboard?${query}`)
      .then(d => setEntries(d.entries))
      .catch(e => setError(friendlyError(e)))
      .finally(() => setLoading(false));
  }
  useEffect(load, [scope, courseId]);

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3 flex justify-between items-center">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
        <span className="font-semibold text-gray-700">Leaderboard</span>
      </nav>
      <div className="max-w-2xl mx-auto p-6">
        <div className="flex flex-wrap gap-3 mb-6 items-center">
          {['global', 'course'].map(s => (
            <button key={s} onClick={() => setScope(s)}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${scope === s ? 'bg-blue-600 text-white' : 'bg-white border hover:bg-gray-50 text-gray-700'}`}>
              {s === 'global' ? 'Global' : 'Course'}
            </button>
          ))}
          {scope === 'course' && courses.length > 0 && (
            <select value={courseId} onChange={e => setCourseId(e.target.value)} className="border rounded-lg px-3 py-2 bg-white" aria-label="Course">
              {courses.map(c => <option key={c._id} value={c._id}>{c.title}</option>)}
            </select>
          )}
        </div>
        <ErrorState message={error} onRetry={load} />
        {scope === 'course' && courses.length === 0 ? (
          <div className="bg-white rounded-xl shadow"><EmptyState>You're not in any course yet, so there's no course leaderboard.</EmptyState></div>
        ) : loading ? <LoadingState text="Loading leaderboard..." /> : !error && (
          <div className="space-y-3">
            {entries.map((e, i) => (
              <div key={e.user?._id || i} className={`bg-white rounded-xl shadow p-4 flex items-center gap-4 ${i < 3 ? 'border-l-4 border-blue-400' : ''}`}>
                <span className="text-2xl w-8 text-center">{medals[i] || `#${i + 1}`}</span>
                <div className="flex-1">
                  <p className="font-semibold">{e.user?.name || 'Unknown'}</p>
                  <p className="text-gray-500 text-sm">{e.streak} day streak · {e.studyMinutes} min</p>
                </div>
                <span className="text-xl font-bold text-blue-600">{e.totalScore}</span>
              </div>
            ))}
            {entries.length === 0 && <div className="bg-white rounded-xl shadow"><EmptyState>No quiz results yet.</EmptyState></div>}
          </div>
        )}
      </div>
    </div>
  );
}
