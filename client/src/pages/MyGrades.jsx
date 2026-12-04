import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav, formatDate } from '../components/ui';

const average = (entries) => (entries.length ? Math.round(entries.reduce((t, e) => t + e.score, 0) / entries.length) : null);

export default function MyGrades() {
  const [courses, setCourses] = useState([]); // [{ course, entries }]
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const { courses: enrolled } = await apiJSON('/courses');
      const rows = await Promise.all(enrolled.map(async (course) => {
        const { entries } = await apiJSON(`/courses/${course._id}/gradebook/me`);
        return { course, entries: entries.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)) };
      }));
      setCourses(rows);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav />
      <div className="max-w-3xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-6">My grades</h2>
        <ErrorState message={error} onRetry={load} />
        {loading ? <LoadingState text="Loading grades..." /> : !error && courses.length === 0 ? (
          <div className="bg-white rounded-xl shadow">
            <EmptyState>You're not enrolled in any courses yet. <Link to="/courses/browse" className="text-blue-600 hover:underline">Browse courses</Link>.</EmptyState>
          </div>
        ) : (
          <div className="space-y-6">
            {courses.map(({ course, entries }) => {
              const avg = average(entries);
              return (
                <section key={course._id} className="bg-white rounded-xl shadow overflow-hidden">
                  <div className="flex justify-between items-center px-5 py-4 border-b">
                    <h3 className="font-semibold">{course.title}</h3>
                    <span className="text-sm text-gray-600">Course average: <strong className="text-blue-700">{avg === null ? '–' : `${avg}%`}</strong></span>
                  </div>
                  {entries.length === 0 ? <EmptyState>No graded quizzes yet.</EmptyState> : (
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 text-gray-600 text-left">
                        <tr><th className="px-5 py-2">Quiz</th><th className="px-5 py-2 text-right">Score</th><th className="px-5 py-2">Date</th></tr>
                      </thead>
                      <tbody>
                        {entries.map(e => (
                          <tr key={e._id} className="border-t">
                            <td className="px-5 py-2">
                              {e.quizId?.title || 'Deleted quiz'}
                              {e.source === 'manual-override' && <span className="ml-2 text-xs bg-orange-50 text-orange-600 px-2 py-0.5 rounded">set by teacher</span>}
                            </td>
                            <td className={`px-5 py-2 text-right font-semibold ${e.score >= 60 ? 'text-green-600' : 'text-red-500'}`}>{e.score}%</td>
                            <td className="px-5 py-2 text-gray-600">{formatDate(e.updatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
