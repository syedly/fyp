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
    setState((s) => ({ ...s, loading: true, error: '' }));
    apiJSON(path)
      .then((d) => setState({ items: d.quizzes, loading: false, error: '' }))
      .catch((err) => setState({ items: [], loading: false, error: friendlyError(err) }));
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
    <div className="feham-shell">
      <PageNav>
        <Link to="/quiz/create" className="feham-btn text-sm py-2 px-3">
          <Plus className="w-4 h-4" /> Create quiz
        </Link>
      </PageNav>
      <div className="feham-page space-y-10" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">Quizzes</p>
          <h1 className="feham-title">My quizzes</h1>
          <p className="feham-subtitle">Manage live sessions, results, and practice quizzes in one place.</p>
        </div>

        <section aria-labelledby="mine-heading">
          <h2 id="mine-heading" className="font-display font-bold text-lg text-gray-700 mb-3">
            Created by you
          </h2>
          {mine.loading ? (
            <LoadingState text="Loading your quizzes…" />
          ) : mine.error ? (
            <ErrorState message={mine.error} onRetry={mine.reload} />
          ) : mine.items.length === 0 ? (
            <EmptyState title="No quizzes yet" action={<Link to="/quiz/create" className="feham-btn text-sm">Create one</Link>}>
              Start with a topic, PDF, or YouTube video — Feham can draft the questions.
            </EmptyState>
          ) : (
            <div className="grid gap-3">
              {mine.items.map((q) => (
                <article key={q._id} className="feham-card p-5 flex flex-wrap justify-between items-center gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display font-bold text-gray-700">{q.title}</h3>
                      {q.isLive && <LiveBadge />}
                    </div>
                    <p className="text-gray-500 text-sm mt-1">
                      {q.course ? q.course.title : q.mode === 'peer-to-peer' ? 'Practice quiz' : 'No course'} ·{' '}
                      {SOURCE_LABELS[q.sourceType] || q.sourceType} · {q.questionCount} questions · {q.submissionCount}{' '}
                      submission{q.submissionCount === 1 ? '' : 's'} · {formatDate(q.createdAt)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Link to={`/quiz/${q._id}/manage`} className="feham-action feham-action-teal">
                      Manage
                    </Link>
                    <Link to={`/quiz/${q._id}/results`} className="feham-action feham-action-navy">
                      Results
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {isStudent && (
          <section aria-labelledby="shared-heading">
            <h2 id="shared-heading" className="font-display font-bold text-lg text-gray-700 mb-3">
              Shared with me
            </h2>
            {shared.loading ? (
              <LoadingState text="Loading shared quizzes…" />
            ) : shared.error ? (
              <ErrorState message={shared.error} onRetry={shared.reload} />
            ) : shared.items.length === 0 ? (
              <EmptyState title="Nothing shared yet">When a friend shares a practice quiz, it shows up here.</EmptyState>
            ) : (
              <div className="grid gap-3">
                {shared.items.map((q) => (
                  <article key={q._id} className="feham-card p-5 flex flex-wrap justify-between items-center gap-3">
                    <div>
                      <h3 className="font-display font-bold text-gray-700">{q.title}</h3>
                      <p className="text-gray-500 text-sm mt-1">
                        From {q.creatorName} · {q.questionCount} questions
                      </p>
                    </div>
                    {q.submitted ? (
                      <span className="feham-chip !bg-green-50 !text-green-700">Your score: {q.score}%</span>
                    ) : (
                      <Link to={`/quiz/${q._id}/take`} className="feham-btn text-sm py-2 px-4">
                        Take
                      </Link>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
