import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Flag, Trophy, Users } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav, formatDate } from '../components/ui';

export default function QuizResults() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function load() {
    setLoading(true);
    setError('');
    apiJSON(`/quizzes/${id}/results`)
      .then(setData)
      .catch((err) => setError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, [id]);

  const cards =
    data &&
    [
      { label: 'Submissions', value: data.summary.count, icon: Users, color: 'text-blue-600' },
      {
        label: 'Average score',
        value: data.summary.averageScore === null ? '–' : `${data.summary.averageScore}%`,
        icon: Trophy,
        color: 'text-green-600',
      },
      { label: 'Flagged', value: data.summary.flaggedCount, icon: Flag, color: 'text-red-600' },
    ];

  return (
    <div className="feham-shell">
      <PageNav back={`/quiz/${id}/manage`} backLabel="Manage quiz" />
      <div className="feham-page" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">Outcomes</p>
          <h1 className="feham-title">Results</h1>
          {data && (
            <p className="feham-subtitle">
              {data.quiz.title} · {data.quiz.questionCount} questions
            </p>
          )}
        </div>

        {loading ? (
          <LoadingState text="Loading results…" />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
              {cards.map(({ label, value, icon: Icon, color }) => (
                <div key={label} className="feham-stat flex items-center gap-4">
                  <Icon className={`w-7 h-7 ${color} shrink-0`} aria-hidden="true" />
                  <div>
                    <p className={`feham-stat-value text-[1.65rem] ${color}`}>{value}</p>
                    <p className="feham-stat-label">{label}</p>
                  </div>
                </div>
              ))}
            </div>

            {data.submissions.length === 0 ? (
              <EmptyState title="No submissions yet">Results appear once students finish.</EmptyState>
            ) : (
              <div className="feham-panel overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-gray-600 text-left">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Student</th>
                        <th className="px-4 py-3 font-semibold">Email</th>
                        <th className="px-4 py-3 font-semibold text-right">Score</th>
                        <th className="px-4 py-3 font-semibold">Flagged</th>
                        <th className="px-4 py-3 font-semibold text-right">Tab switches</th>
                        <th className="px-4 py-3 font-semibold">Auto-submitted</th>
                        <th className="px-4 py-3 font-semibold">Submitted at</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.submissions.map((s) => (
                        <tr key={s._id} className="border-t border-gray-100 hover:bg-blue-50/40">
                          <td className="px-4 py-3 font-medium">{s.studentName}</td>
                          <td className="px-4 py-3 text-gray-600">{s.studentEmail}</td>
                          <td className="px-4 py-3 text-right font-bold">{s.score}%</td>
                          <td className="px-4 py-3">
                            {s.flaggedForCheating ? <span className="text-red-600 font-semibold">Yes</span> : 'No'}
                          </td>
                          <td className="px-4 py-3 text-right">{s.blurEventCount}</td>
                          <td className="px-4 py-3">{s.autoSubmitted ? 'Yes' : 'No'}</td>
                          <td className="px-4 py-3 text-gray-600">{formatDate(s.submittedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
