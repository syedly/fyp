import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BarChart3, Bot, CheckCircle2, Loader2, Mail, MonitorPlay, Play, Share2, Square } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { CopyButton, ErrorState, LiveBadge, LoadingState, PageNav, SOURCE_LABELS } from '../components/ui';

/** Spec v2 Phase 13: an AI quiz made under the "review" AI setting is checked, edited if needed and approved here. */
function AiReview({ quiz, onSaved }) {
  const [qs, setQs] = useState(quiz.questions.map((q) => ({ questionText: q.questionText, options: [...q.options], correctOptionIndex: q.correctOptionIndex, explanation: q.explanation || '' })));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (i, patch) => { setQs(qs.map((q, j) => (j === i ? { ...q, ...patch } : q))); setDirty(true); };
  async function run(fn) {
    setBusy(true); setErr('');
    try { const { quiz: q } = await fn(); onSaved(q); setDirty(false); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  return (
    <div className="feham-panel space-y-3">
      <h2 className="font-display font-bold text-lg flex items-center gap-2"><Bot className="w-5 h-5 text-amber-600" /> Review the AI questions</h2>
      <p className="text-sm text-gray-600">The university asks you to check AI-generated questions before students see them. Fix anything that is wrong, save, then approve.</p>
      <ol className="space-y-3">
        {qs.map((q, i) => (
          <li key={i} className="border rounded-xl p-3">
            <label className="text-xs text-gray-500">Question {i + 1}
              <textarea className="feham-field mt-1 text-sm" rows={2} value={q.questionText} onChange={(e) => set(i, { questionText: e.target.value })} />
            </label>
            <div className="grid sm:grid-cols-2 gap-1 mt-1">
              {q.options.map((o, k) => (
                <label key={k} className={`ai-option ${q.correctOptionIndex === k ? 'is-right' : ''}`}>
                  <input type="radio" name={`q${i}`} checked={q.correctOptionIndex === k} onChange={() => set(i, { correctOptionIndex: k })} aria-label={`Option ${'ABCD'[k]} is correct`} />
                  <input className="feham-field !py-1 text-sm" value={o} onChange={(e) => set(i, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} aria-label={`Option ${'ABCD'[k]}`} />
                </label>
              ))}
            </div>
            <input className="feham-field !py-1 text-xs mt-1" value={q.explanation} onChange={(e) => set(i, { explanation: e.target.value })} placeholder="Explanation" aria-label="Explanation" />
            <button type="button" className="text-xs text-red-600 mt-1" disabled={qs.length === 1} onClick={() => { setQs(qs.filter((_, j) => j !== i)); setDirty(true); }}>Remove question</button>
          </li>
        ))}
      </ol>
      <ErrorState message={err} />
      <div className="flex flex-wrap gap-2 justify-end">
        <button type="button" className="border px-4 py-2 rounded-xl text-sm font-semibold" disabled={busy || !dirty} onClick={() => run(() => apiJSON(`/quizzes/${quiz._id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questions: qs }) }))}>Save changes</button>
        <button type="button" className="feham-btn" disabled={busy || dirty} title={dirty ? 'Save your changes first' : ''} onClick={() => run(() => apiJSON(`/quizzes/${quiz._id}/approve`, { method: 'POST' }))}><CheckCircle2 className="w-4 h-4" /> Approve quiz</button>
      </div>
    </div>
  );
}

export default function QuizManage() {
  const { id } = useParams();
  const [quiz, setQuiz] = useState(null);
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);

  const [emailsText, setEmailsText] = useState('');
  const [share, setShare] = useState(null);

  function load() {
    setLoading(true);
    setLoadError('');
    apiJSON(`/quizzes/${id}`)
      .then((d) => {
        if (!d.canManage) throw new Error('Only the quiz creator or the course teacher can manage this quiz.');
        setQuiz(d.quiz);
        setCourse(d.course);
      })
      .catch((err) => setLoadError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, [id]);

  async function setLive(action) {
    if (action === 'end' && !window.confirm('End this quiz now? Students still taking it will be submitted automatically.')) return;
    setWorking(true);
    setError('');
    try {
      const { quiz: updated } = await apiJSON(`/quizzes/${id}/${action}`, { method: 'POST' });
      setQuiz((q) => ({ ...q, isLive: updated.isLive }));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setWorking(false);
    }
  }

  async function shareQuiz(e) {
    e.preventDefault();
    setError('');
    const emails = emailsText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (emails.length === 0) return setError('Enter at least one email address.');
    setWorking(true);
    try {
      const data = await apiJSON(`/quizzes/${id}/share`, { method: 'POST', body: JSON.stringify({ emails }) });
      setShare(data);
      setQuiz((q) => ({ ...q, sharedWithEmails: [...new Set([...(q.sharedWithEmails || []), ...data.sharedWith])] }));
      setEmailsText('');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setWorking(false);
    }
  }

  if (loading) {
    return (
      <div className="feham-shell">
        <PageNav />
        <LoadingState text="Loading quiz…" />
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="feham-shell">
        <PageNav />
        <div className="feham-page">
          <ErrorState message={loadError} onRetry={load} />
        </div>
      </div>
    );
  }

  const teacherLed = quiz.mode === 'teacher-led';
  const takeLink = `${window.location.origin}/quiz/${quiz._id}/take`;

  return (
    <div className="feham-shell">
      <PageNav back="/quizzes" backLabel="My quizzes" />
      <div className="feham-page max-w-3xl space-y-6" data-enter>
        <div className="feham-panel">
          <div className="flex justify-between items-start gap-4">
            <div>
              <p className="feham-kicker mb-2">Quiz</p>
              <h1 className="feham-title text-[1.65rem]">{quiz.title}</h1>
              <p className="feham-subtitle mt-2">
                {course ? course.title : teacherLed ? 'No course' : 'Practice quiz'} · {SOURCE_LABELS[quiz.sourceType] || quiz.sourceType} ·{' '}
                {quiz.questions.length} question{quiz.questions.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              {quiz.isLive && <LiveBadge />}
              {quiz.aiModel && (
                <span className="feham-chip">
                  <Bot className="w-3 h-3" /> {quiz.aiModel}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-5">
            <Link to={`/quiz/${quiz._id}/results`} className="feham-action feham-action-navy">
              <BarChart3 className="w-4 h-4" /> View results
            </Link>
            {!teacherLed && (
              <Link to={`/quiz/${quiz._id}/take`} className="feham-action feham-action-teal">
                <Play className="w-4 h-4" /> Take it yourself
              </Link>
            )}
          </div>
        </div>

        <ErrorState message={error} />

        {teacherLed && quiz.aiReview?.required && !quiz.aiReview.approvedAt && !quiz.isLive && (
          <AiReview quiz={quiz} onSaved={(q) => setQuiz((old) => ({ ...old, ...q }))} />
        )}

        {teacherLed && (
          <div className="feham-panel">
            {!quiz.courseId ? (
              <p className="text-gray-600">This quiz isn&apos;t attached to a course, so it can&apos;t go live.</p>
            ) : quiz.isLive ? (
              <div className="text-center space-y-4">
                <p className="feham-label">Access code — students join with this</p>
                <p className="font-display text-6xl font-extrabold tracking-widest text-blue-600 leading-none">{quiz.accessCode}</p>
                <div className="flex justify-center">
                  <CopyButton text={quiz.accessCode} label="Copy code" />
                </div>
                <p className="text-gray-700 text-sm">
                  Students: <strong>Dashboard → Join Quiz → enter this code</strong>
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <Link to={`/quiz/${quiz._id}/live-monitor`} className="feham-btn">
                    <MonitorPlay className="w-4 h-4" /> Open live monitor
                  </Link>
                  <button
                    type="button"
                    onClick={() => setLive('end')}
                    disabled={working}
                    className="inline-flex items-center gap-2 bg-red-600 text-white px-4 py-2.5 rounded-xl font-bold hover:bg-red-700 disabled:opacity-50"
                  >
                    {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" />} End quiz
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap justify-between items-center gap-4">
                <p className="text-gray-600">{quiz.aiReview?.required && !quiz.aiReview.approvedAt ? 'Approve the AI questions above before going live.' : 'When you go live, students join with a 6-digit code.'}</p>
                <button
                  type="button"
                  onClick={() => setLive('go-live')}
                  disabled={working || (quiz.aiReview?.required && !quiz.aiReview.approvedAt)}
                  className="inline-flex items-center gap-2 bg-emerald-600 text-white px-5 py-2.5 rounded-xl font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Go live
                </button>
              </div>
            )}
          </div>
        )}

        {!teacherLed && (
          <div className="feham-panel space-y-4">
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <Share2 className="w-5 h-5 text-blue-600" /> Share with friends
            </h2>
            <form onSubmit={shareQuiz} className="space-y-3">
              <label className="block">
                <span className="feham-label">Email addresses</span>
                <textarea
                  className="feham-field mt-1 h-20 disabled:bg-gray-100"
                  disabled={working}
                  placeholder="friend@example.com, another@example.com"
                  value={emailsText}
                  onChange={(e) => setEmailsText(e.target.value)}
                />
              </label>
              <button type="submit" disabled={working} className="feham-btn">
                {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Share
              </button>
            </form>
            {share && (
              <div className="bg-green-50 border border-green-200 rounded-xl p-4 space-y-2">
                <p className="flex items-center gap-2 text-green-800 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> Shared with {share.sharedWith.join(', ')}.
                  {share.emailSent
                    ? ' An email was sent.'
                    : ' No email was sent (email is not set up), so send them the link below.'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 min-w-0 bg-white border rounded-lg px-2 py-1.5 text-sm break-all">{share.shareLink}</code>
                  <CopyButton text={share.shareLink} label="Copy link" />
                </div>
              </div>
            )}
            {!share && (quiz.sharedWithEmails || []).length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-0 bg-gray-50 border rounded-lg px-2 py-1.5 text-sm break-all">{takeLink}</code>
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

        <section className="space-y-3">
          <h2 className="font-display font-bold text-lg text-gray-700">Questions</h2>
          {quiz.questions.map((q, i) => (
            <article key={q._id || i} className="feham-card p-5">
              <p className="font-semibold mb-3">
                <span className="text-gray-400 mr-2">{i + 1}.</span>
                {q.questionText}
              </p>
              <ul className="space-y-1.5">
                {q.options.map((opt, oi) => (
                  <li
                    key={oi}
                    className={`px-3 py-2 rounded-lg border text-sm ${
                      oi === q.correctOptionIndex
                        ? 'border-green-500 bg-green-50 text-green-800 font-semibold'
                        : 'border-gray-200'
                    }`}
                  >
                    <span className="mr-2">{String.fromCharCode(65 + oi)}.</span>
                    {opt}
                    {oi === q.correctOptionIndex && <span className="ml-2 text-xs">(correct)</span>}
                  </li>
                ))}
              </ul>
              {q.explanation && (
                <p className="text-sm text-gray-600 mt-3">
                  <strong>Why:</strong> {q.explanation}
                </p>
              )}
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
