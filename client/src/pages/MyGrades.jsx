import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav, formatDate } from '../components/ui';

const average = (entries) => (entries.length ? Math.round(entries.reduce((t, e) => t + e.score, 0) / entries.length) : null);

export default function MyGrades() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const { courses: enrolled } = await apiJSON('/courses');
      const rows = await Promise.all(
        enrolled.map(async (course) => {
          const { entries } = await apiJSON(`/courses/${course._id}/gradebook/me`);
          return { course, entries: entries.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)) };
        }),
      );
      setCourses(rows);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="feham-shell">
      <PageNav />
      <div className="feham-page max-w-3xl" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">Progress</p>
          <h1 className="feham-title">My grades</h1>
          <p className="feham-subtitle">Scores from every course you are enrolled in.</p>
        </div>

        <ErrorState message={error} onRetry={load} />

        {loading ? (
          <LoadingState text="Loading grades…" />
        ) : !error && courses.length === 0 ? (
          <EmptyState
            title="Not enrolled yet"
            action={
              <Link to="/courses/browse" className="feham-btn text-sm">
                Browse courses
              </Link>
            }
          >
            Join a course to see grades here.
          </EmptyState>
        ) : (
          <div className="space-y-5">
            {courses.map(({ course, entries }) => {
              const avg = average(entries);
              return (
                <section key={course._id} className="feham-panel overflow-hidden p-0">
                  <div className="flex flex-wrap justify-between items-center gap-2 px-5 py-4 border-b border-gray-100">
                    <h2 className="font-display font-bold text-gray-700">{course.title}</h2>
                    <span className="text-sm text-gray-600">
                      Average:{' '}
                      <strong className="text-blue-700">{avg === null ? '–' : `${avg}%`}</strong>
                    </span>
                  </div>
                  {entries.length === 0 ? (
                    <EmptyState>No graded quizzes yet.</EmptyState>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-gray-600 text-left">
                          <tr>
                            <th className="px-5 py-2.5 font-semibold">Quiz</th>
                            <th className="px-5 py-2.5 font-semibold text-right">Score</th>
                            <th className="px-5 py-2.5 font-semibold">Date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {entries.map((e) => (
                            <tr key={e._id} className="border-t border-gray-100">
                              <td className="px-5 py-2.5">
                                {e.quizId?.title || 'Deleted quiz'}
                                {e.source === 'manual-override' && (
                                  <span className="ml-2 feham-chip !bg-orange-50 !text-orange-700">set by teacher</span>
                                )}
                              </td>
                              <td className={`px-5 py-2.5 text-right font-bold ${e.score >= 60 ? 'text-green-600' : 'text-red-500'}`}>
                                {e.score}%
                              </td>
                              <td className="px-5 py-2.5 text-gray-600">{formatDate(e.updatedAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
