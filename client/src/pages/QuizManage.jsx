import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BarChart3, Bot, CheckCircle2, Loader2, Mail, MonitorPlay, Play, Share2, Square } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { CopyButton, ErrorState, LiveBadge, LoadingState, PageNav, SOURCE_LABELS } from '../components/ui';

export default function QuizManage() {
  const { id } = useParams();
  const [quiz, setQuiz] = useState(null);
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);

  // Sharing (peer-to-peer)
  const [emailsText, setEmailsText] = useState('');
  const [share, setShare] = useState(null);

  function load() {
    setLoading(true);
    setLoadError('');
    apiJSON(`/quizzes/${id}`)
      .then(d => {
        if (!d.canManage) throw new Error('Only the quiz creator or the course teacher can manage this quiz.');
        setQuiz(d.quiz);
        setCourse(d.course);
      })
      .catch(err => setLoadError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, [id]);

  async function setLive(action) {
    if (action === 'end' && !window.confirm('End this quiz now? Students still taking it will be submitted automatically.')) return;
    setWorking(true);
    setError('');
    try {
      const { quiz: updated } = await apiJSON(`/quizzes/${id}/${action}`, { method: 'POST' });
      setQuiz(q => ({ ...q, isLive: updated.isLive }));
    } catch (err) { setError(friendlyError(err)); }
    finally { setWorking(false); }
  }

  async function shareQuiz(e) {
    e.preventDefault();
    setError('');
    const emails = emailsText.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    if (emails.length === 0) return setError('Enter at least one email address.');
    setWorking(true);
    try {
      const data = await apiJSON(`/quizzes/${id}/share`, { method: 'POST', body: JSON.stringify({ emails }) });
      setShare(data);
      setQuiz(q => ({ ...q, sharedWithEmails: [...new Set([...(q.sharedWithEmails || []), ...data.sharedWith])] }));
      setEmailsText('');
    } catch (err) { setError(friendlyError(err)); }
    finally { setWorking(false); }
  }

  if (loading) return <div className="min-h-screen bg-gray-50"><PageNav /><LoadingState text="Loading quiz..." /></div>;
  if (loadError) {
    return (
      <div className="min-h-screen bg-gray-50">
        <PageNav />
        <div className="max-w-3xl mx-auto p-6"><ErrorState message={loadError} onRetry={load} /></div>
      </div>
    );
  }

  const teacherLed = quiz.mode === 'teacher-led';
  const takeLink = `${window.location.origin}/quiz/${quiz._id}/take`;

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav back="/quizzes" backLabel="My quizzes" />
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <div className="bg-white rounded-xl shadow p-6">
          <div className="flex justify-between items-start gap-4">
            <div>
              <h2 className="text-2xl font-bold">{quiz.title}</h2>
              <p className="text-gray-600 mt-1">
                {course ? course.title : teacherLed ? 'No course' : 'Practice quiz'} · {SOURCE_LABELS[quiz.sourceType] || quiz.sourceType} · {quiz.questions.length} question{quiz.questions.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              {quiz.isLive && <LiveBadge />}
              {quiz.aiModel && (
                <span className="inline-flex items-center gap-1 text-xs bg-purple-50 text-purple-700 px-2 py-0.5 rounded">
                  <Bot className="w-3 h-3" /> {quiz.aiModel}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <Link to={`/quiz/${quiz._id}/results`} className="inline-flex items-center gap-2 border px-4 py-2 rounded hover:bg-gray-50">
              <BarChart3 className="w-4 h-4" /> View results
            </Link>
            {!teacherLed && (
              <Link to={`/quiz/${quiz._id}/take`} className="inline-flex items-center gap-2 border px-4 py-2 rounded hover:bg-gray-50">
                <Play className="w-4 h-4" /> Take it yourself
              </Link>
            )}
          </div>
        </div>

        <ErrorState message={error} />

        {teacherLed && (
          <div className="bg-white rounded-xl shadow p-6">
            {!quiz.courseId ? (
              <p className="text-gray-600">This quiz isn't attached to a course, so it can't go live.</p>
            ) : quiz.isLive ? (
              <div className="text-center space-y-4">
                <p className="text-gray-500 text-sm">Access code</p>
                <p className="text-6xl font-mono font-bold tracking-widest text-blue-600">{quiz.accessCode}</p>
                <CopyButton text={quiz.accessCode} label="Copy code" />
                <p className="text-gray-700">Students: <strong>Dashboard → Join Quiz → enter this code</strong></p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <Link to={`/quiz/${quiz._id}/live-monitor`} className="inline-flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
                    <MonitorPlay className="w-4 h-4" /> Open live monitor
                  </Link>
                  <button onClick={() => setLive('end')} disabled={working}
                    className="inline-flex items-center gap-2 bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50">
                    {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" />} End quiz
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap justify-between items-center gap-4">
                <p className="text-gray-600">When you go live, students can join with a 6-digit code.</p>
                <button onClick={() => setLive('go-live')} disabled={working}
                  className="inline-flex items-center gap-2 bg-green-600 text-white px-5 py-2 rounded hover:bg-green-700 disabled:opacity-50">
                  {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Go live
                </button>
              </div>
            )}
          </div>
        )}

        {!teacherLed && (
          <div className="bg-white rounded-xl shadow p-6 space-y-4">
            <h3 className="font-semibold text-lg flex items-center gap-2"><Share2 className="w-5 h-5" /> Share with friends</h3>
            <form onSubmit={shareQuiz} className="space-y-3">
              <textarea className="w-full border rounded px-3 py-2 h-20 disabled:bg-gray-100" disabled={working}
                placeholder="friend@example.com, another@example.com (comma or one per line)"
                value={emailsText} onChange={e => setEmailsText(e.target.value)} />
              <button type="submit" disabled={working}
                className="inline-flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50">
                {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Share
              </button>
            </form>
            {share && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4 space-y-2">
                <p className="flex items-center gap-2 text-green-800">
                  <CheckCircle2 className="w-4 h-4" /> Shared with {share.sharedWith.join(', ')}.
                  {share.emailSent ? ' An email was sent.' : ' No email was sent (email is not set up), so send them the link below.'}
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-white border rounded px-2 py-1 text-sm break-all">{share.shareLink}</code>
                  <CopyButton text={share.shareLink} label="Copy link" />
                </div>
              </div>
            )}
            {!share && (quiz.sharedWithEmails || []).length > 0 && (
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-gray-50 border rounded px-2 py-1 text-sm break-all">{takeLink}</code>
                <CopyButton text={takeLink} label="Copy link" />
              </div>
            )}
            <p className="text-sm text-gray-500">
              {(quiz.sharedWithEmails || []).length
                ? `Shared with: ${quiz.sharedWithEmails.join(', ')}. Only these people can open the link.`
                : 'Only people you share with can open the link.'}
            </p>
          </div>
        )}

        <div className="space-y-3">
          <h3 className="font-semibold text-lg">Questions</h3>
          {quiz.questions.map((q, i) => (
            <div key={q._id || i} className="bg-white rounded-xl shadow p-5">
              <p className="font-medium mb-3"><span className="text-gray-400 mr-2">{i + 1}.</span>{q.questionText}</p>
              <ul className="space-y-1">
                {q.options.map((opt, oi) => (
                  <li key={oi} className={`px-3 py-2 rounded border text-sm ${oi === q.correctOptionIndex ? 'border-green-500 bg-green-50 text-green-800 font-medium' : 'border-gray-200'}`}>
                    <span className="mr-2">{String.fromCharCode(65 + oi)}.</span>{opt}
                    {oi === q.correctOptionIndex && <span className="ml-2 text-xs">(correct)</span>}
                  </li>
                ))}
              </ul>
              {q.explanation && <p className="text-sm text-gray-600 mt-3"><strong>Why:</strong> {q.explanation}</p>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
