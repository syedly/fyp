import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Flag, Loader2, Square } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { getSocket } from '../lib/socket';
import { CopyButton, EmptyState, ErrorState, LiveBadge, LoadingState, PageNav, formatDate } from '../components/ui';

export default function LiveQuizMonitor() {
  const { id } = useParams();
  const [quiz, setQuiz] = useState(null);
  const [submissions, setSubmissions] = useState([]); // newest first: { name, score, flagged, autoSubmitted, at }
  const [flagged, setFlagged] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ending, setEnding] = useState(false);
  const [socketWarning, setSocketWarning] = useState('');

  async function endQuiz() {
    if (!window.confirm('End this quiz now? Students still taking it will be submitted automatically.')) return;
    setEnding(true);
    setError('');
    try {
      const { quiz: updated } = await apiJSON(`/quizzes/${id}/end`, { method: 'POST' });
      setQuiz(q => ({ ...q, isLive: updated.isLive }));
    } catch (err) { setError(friendlyError(err)); }
    finally { setEnding(false); }
  }

  useEffect(() => {
    // Quiz details (access code) + submissions so far, then live updates from the monitor room.
    Promise.all([apiJSON(`/quizzes/${id}`), apiJSON(`/quizzes/${id}/results`)])
      .then(([q, r]) => {
        setQuiz(q.quiz);
        setSubmissions(r.submissions
          .map(s => ({ name: s.studentName, score: s.score, flagged: s.flaggedForCheating, autoSubmitted: s.autoSubmitted, at: s.submittedAt }))
          .sort((a, b) => new Date(b.at) - new Date(a.at)));
        setFlagged(r.submissions.filter(s => s.flaggedForCheating).map(s => ({ name: s.studentName, blurEventCount: s.blurEventCount })));
      })
      .catch(err => setError(friendlyError(err)))
      .finally(() => setLoading(false));

    const socket = getSocket();
    if (!socket) {
      setSocketWarning('Live updates are not connected. Refresh the page to see new submissions.');
      return undefined;
    }
    const onSubmission = (e) => setSubmissions(list => [
      { name: e.studentName, score: e.score, flagged: e.flaggedForCheating, autoSubmitted: e.autoSubmitted, at: new Date().toISOString() },
      ...list,
    ]);
    const onFlagged = ({ studentName, blurEventCount }) => setFlagged(f => [...f, { name: studentName, blurEventCount }]);
    socket.emit('join-quiz-monitor', id, (res) => {
      if (!res?.ok) setSocketWarning('Could not join live updates for this quiz.');
    });
    socket.on('submission-update', onSubmission);
    socket.on('student-flagged', onFlagged);
    return () => {
      socket.off('submission-update', onSubmission);
      socket.off('student-flagged', onFlagged);
    };
  }, [id]);

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav back={`/quiz/${id}/manage`} backLabel="Manage quiz" />
      <div className="max-w-3xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-2">Live Quiz Monitor</h2>
        {loading ? <LoadingState text="Loading quiz..." /> : (
          <>
            <ErrorState message={error} />
            {socketWarning && <p className="text-orange-600 text-sm mb-4">{socketWarning}</p>}
            {quiz && (
              <div className="bg-white rounded-xl shadow p-6 mb-6">
                <div className="flex flex-wrap justify-between items-center gap-4">
                  <div>
                    <p className="text-gray-600">{quiz.title}</p>
                    {quiz.isLive ? (
                      <div className="flex items-center gap-3 mt-2">
                        <span className="text-4xl font-mono font-bold tracking-widest text-blue-600">{quiz.accessCode}</span>
                        <CopyButton text={quiz.accessCode} label="Copy code" />
                        <LiveBadge />
                      </div>
                    ) : (
                      <p className="mt-2 inline-block bg-gray-200 text-gray-700 px-3 py-1 rounded">This quiz is not live</p>
                    )}
                  </div>
                  {quiz.isLive && (
                    <button onClick={endQuiz} disabled={ending}
                      className="inline-flex items-center gap-2 bg-red-600 text-white px-5 py-2 rounded hover:bg-red-700 disabled:opacity-50">
                      {ending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" />} End quiz
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl shadow p-6 text-center mb-6">
              <p className="text-6xl font-bold text-blue-600">{submissions.length}</p>
              <p className="text-gray-500 mt-1">Submissions received</p>
            </div>

            {flagged.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-6">
                <h3 className="font-semibold text-red-700 mb-3 flex items-center gap-2"><Flag className="w-4 h-4" /> Flagged Students</h3>
                <div className="space-y-2">
                  {flagged.map((f, i) => (
                    <div key={i} className="flex justify-between items-center bg-white rounded p-3 border border-red-100">
                      <span className="text-sm font-medium">{f.name}</span>
                      <span className="text-red-500 text-sm">{f.blurEventCount} tab switches</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl shadow">
              <h3 className="font-semibold px-5 pt-4">Submissions</h3>
              {submissions.length === 0 ? <EmptyState>Waiting for students to submit...</EmptyState> : (
                <ul className="divide-y">
                  {submissions.map((s, i) => (
                    <li key={i} className="flex justify-between items-center px-5 py-3">
                      <span>
                        <span className="font-medium">{s.name}</span>
                        {s.autoSubmitted && <span className="ml-2 text-xs text-orange-600">auto-submitted</span>}
                        {s.flagged && <span className="ml-2 text-xs text-red-600">flagged</span>}
                      </span>
                      <span className="flex items-center gap-4">
                        <span className="text-gray-400 text-xs">{formatDate(s.at)}</span>
                        <span className="font-semibold w-12 text-right">{s.score}%</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
