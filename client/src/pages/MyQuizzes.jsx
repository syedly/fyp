import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { EmptyState, ErrorState, LiveBadge, LoadingState, PageNav, SOURCE_LABELS, formatDate } from '../components/ui';

function useList(path, enabled = true) {
  const [state, setState] = useState({ items: [], loading: enabled, error: '' });
  function load() {
    if (!enabled) return;
    setState(s => ({ ...s, loading: true, error: '' }));
    apiJSON(path)
      .then(d => setState({ items: d.quizzes, loading: false, error: '' }))
      .catch(err => setState({ items: [], loading: false, error: friendlyError(err) }));
  }
  useEffect(load, [path, enabled]);
  return { ...state, reload: load };
}

export default function MyQuizzes() {
  const { user } = useAuth();
  const isStudent = user?.role === 'Student';
  const mine = useList('/quizzes/mine');
  const shared = useList('/quizzes/shared-with-me', isStudent);

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav>
        <Link to="/quiz/create" className="inline-flex items-center gap-1 bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">
          <Plus className="w-4 h-4" /> Create quiz
        </Link>
      </PageNav>
      <div className="max-w-4xl mx-auto p-6 space-y-8">
        <section>
          <h2 className="text-2xl font-bold mb-4">My quizzes</h2>
          {mine.loading ? <LoadingState text="Loading your quizzes..." /> : mine.error ? <ErrorState message={mine.error} onRetry={mine.reload} /> : (
            mine.items.length === 0 ? (
              <div className="bg-white rounded-xl shadow">
                <EmptyState>You haven't created any quizzes yet. <Link to="/quiz/create" className="text-blue-600 hover:underline">Create one</Link>.</EmptyState>
              </div>
            ) : (
              <div className="grid gap-3">
                {mine.items.map(q => (
                  <div key={q._id} className="bg-white rounded-xl shadow p-5 flex flex-wrap justify-between items-center gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold">{q.title}</h3>
                        {q.isLive && <LiveBadge />}
                      </div>
                      <p className="text-gray-500 text-sm">
                        {q.course ? q.course.title : q.mode === 'peer-to-peer' ? 'Practice quiz' : 'No course'} · {SOURCE_LABELS[q.sourceType] || q.sourceType} · {q.questionCount} questions · {q.submissionCount} submission{q.submissionCount === 1 ? '' : 's'} · {formatDate(q.createdAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Link to={`/quiz/${q._id}/manage`} className="bg-blue-50 text-blue-700 px-3 py-1 rounded text-sm hover:bg-blue-100">Manage</Link>
                      <Link to={`/quiz/${q._id}/results`} className="bg-purple-50 text-purple-700 px-3 py-1 rounded text-sm hover:bg-purple-100">Results</Link>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </section>

        {isStudent && (
          <section>
            <h2 className="text-xl font-bold mb-4">Shared with me</h2>
            {shared.loading ? <LoadingState text="Loading shared quizzes..." /> : shared.error ? <ErrorState message={shared.error} onRetry={shared.reload} /> : (
              shared.items.length === 0 ? (
                <div className="bg-white rounded-xl shadow"><EmptyState>Nobody has shared a quiz with you yet.</EmptyState></div>
              ) : (
                <div className="grid gap-3">
                  {shared.items.map(q => (
                    <div key={q._id} className="bg-white rounded-xl shadow p-5 flex flex-wrap justify-between items-center gap-3">
                      <div>
                        <h3 className="font-semibold">{q.title}</h3>
                        <p className="text-gray-500 text-sm">From {q.creatorName} · {q.questionCount} questions</p>
                      </div>
                      {q.submitted ? (
                        <span className="text-green-700 font-semibold">Your score: {q.score}%</span>
                      ) : (
                        <Link to={`/quiz/${q._id}/take`} className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm hover:bg-blue-700">Take</Link>
                      )}
                    </div>
                  ))}
                </div>
              )
            )}
          </section>
        )}
      </div>
    </div>
  );
}
