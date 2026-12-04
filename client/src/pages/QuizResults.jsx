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
      .catch(err => setError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, [id]);

  const cards = data && [
    { label: 'Submissions', value: data.summary.count, icon: Users, color: 'text-blue-600' },
    { label: 'Average score', value: data.summary.averageScore === null ? '–' : `${data.summary.averageScore}%`, icon: Trophy, color: 'text-green-600' },
    { label: 'Flagged', value: data.summary.flaggedCount, icon: Flag, color: 'text-red-600' },
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav back={`/quiz/${id}/manage`} backLabel="Manage quiz" />
      <div className="max-w-5xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-1">Results</h2>
        {data && <p className="text-gray-600 mb-6">{data.quiz.title} · {data.quiz.questionCount} questions</p>}
        {loading ? <LoadingState text="Loading results..." /> : error ? <ErrorState message={error} onRetry={load} /> : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              {cards.map(({ label, value, icon: Icon, color }) => (
                <div key={label} className="bg-white rounded-xl shadow p-5 flex items-center gap-4">
                  <Icon className={`w-8 h-8 ${color}`} />
                  <div>
                    <p className={`text-3xl font-bold ${color}`}>{value}</p>
                    <p className="text-gray-500 text-sm">{label}</p>
                  </div>
                </div>
              ))}
            </div>

            {data.submissions.length === 0 ? (
              <div className="bg-white rounded-xl shadow"><EmptyState>No submissions yet.</EmptyState></div>
            ) : (
              <div className="bg-white rounded-xl shadow overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-gray-600 text-left">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3 text-right">Score</th>
                      <th className="px-4 py-3">Flagged</th>
                      <th className="px-4 py-3 text-right">Tab switches</th>
                      <th className="px-4 py-3">Auto-submitted</th>
                      <th className="px-4 py-3">Submitted at</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.submissions.map(s => (
                      <tr key={s._id} className="border-t">
                        <td className="px-4 py-3 font-medium">{s.studentName}</td>
                        <td className="px-4 py-3 text-gray-600">{s.studentEmail}</td>
                        <td className="px-4 py-3 text-right font-semibold">{s.score}%</td>
                        <td className="px-4 py-3">{s.flaggedForCheating ? <span className="text-red-600 font-medium">Yes</span> : 'No'}</td>
                        <td className="px-4 py-3 text-right">{s.blurEventCount}</td>
                        <td className="px-4 py-3">{s.autoSubmitted ? 'Yes' : 'No'}</td>
                        <td className="px-4 py-3 text-gray-600">{formatDate(s.submittedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
