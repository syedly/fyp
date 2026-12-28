/**
 * Course feedback (end-of-course survey).
 * - Student: rate each current course once (5 statements, 1–5 stars) with an optional comment.
 * - Teacher: response counts for their classes; averages and anonymous comments once enough students answered.
 * The server checks enrolment, ownership, the open/closed switch and the minimum responses.
 */
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, MessageSquareQuote, Star } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import { useLatest } from '../lib/attendanceStore';
import * as ins from '../lib/insightStore';

export function Stars({ value, onChange, label }) {
  return (
    <div className="fb-stars" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((v) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} aria-label={`${v} – ${ins.SCALE_TEXT[v]}`} title={ins.SCALE_TEXT[v]}
          className={`fb-star ${value >= v ? 'is-on' : ''}`} disabled={!onChange} onClick={() => onChange?.(v)}>
          <Star className="w-4 h-4" fill={value >= v ? 'currentColor' : 'none'} />
        </button>
      ))}
    </div>
  );
}

export function Bars({ questions, averages }) {
  return (
    <div className="grid gap-1.5">
      {questions.map((q) => (
        <div key={q.key} className="fb-row">
          <span title={q.text}>{q.text.replace(/^The (course|teacher) /, '').replace(/^Overall, /, 'Overall: ')}</span>
          <span className="fb-bar" aria-hidden="true"><span style={{ width: `${(averages[q.key] / 5) * 100}%` }} /></span>
          <strong className="w-10 text-right">{averages[q.key].toFixed(1)}</strong>
        </div>
      ))}
    </div>
  );
}

const STUDENT_LINKS = [{ to: '/student/feedback', label: 'Course Feedback', icon: <MessageSquareQuote className="w-4 h-4" /> }];

function FeedbackForm({ course, questions, onDone }) {
  const [ratings, setRatings] = useState({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const complete = questions.every((q) => ratings[q.key]);
  async function submit(e) {
    e.preventDefault();
    if (!complete) { setErr('Please answer every statement.'); return; }
    setBusy(true); setErr('');
    try { await ins.submitFeedback({ offeringId: course.offering._id, ratings, comment }); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="mt-2">
      {questions.map((q) => (
        <div key={q.key} className="fb-question">
          <span className="text-sm">{q.text}</span>
          <Stars value={ratings[q.key] || 0} label={q.text} onChange={(v) => setRatings((r) => ({ ...r, [q.key]: v }))} />
        </div>
      ))}
      <label className="block text-xs font-semibold mt-2">Comment (optional, anonymous to your teacher)
        <textarea className="feham-field mt-1" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What worked well? What could be better?" />
      </label>
      {err && <p className="feham-alert feham-alert-error mt-2" role="alert">{err}</p>}
      <button type="submit" className="feham-btn mt-2" disabled={busy}>{busy ? 'Sending…' : 'Submit feedback'}</button>
    </form>
  );
}

export function StudentFeedbackPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const latest = useLatest();
  const load = useCallback(() => { setErr(''); latest(ins.myFeedback()).then(setData).catch((e) => setErr(friendlyError(e))); }, [latest]);
  useEffect(() => { load(); }, [load]);
  const pending = data?.courses.filter((c) => !c.submitted).length || 0;

  return (
    <AppShell kicker="Student" title="Course Feedback" subtitle="Tell the university how your courses are going. Your teacher sees only combined results, never your name." links={STUDENT_LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          {!data.open && <p className="feham-alert mb-3" role="status"><Lock className="w-4 h-4 inline" /> Course feedback is closed right now.</p>}
          {data.open && data.courses.length > 0 && (
            <p className="text-sm text-gray-600 mb-3">{pending ? `${pending} of ${data.courses.length} courses are waiting for your feedback.` : 'Thank you: you have given feedback on every course.'}</p>
          )}
          {data.courses.length === 0 ? <EmptyState title="No courses">Your current courses appear here.</EmptyState> : (
            <div className="grid gap-3">
              {data.courses.map((c) => (
                <article key={c.offering._id} className="feham-card p-3">
                  <div className="flex flex-wrap justify-between gap-2 items-center">
                    <div>
                      <p className="font-semibold text-sm">{c.offering.code} {c.offering.title}</p>
                      <p className="text-xs text-gray-500">{c.offering.teacher?.name || 'Teacher not allocated'} · {c.offering.section} · {c.offering.semester}</p>
                    </div>
                    {c.submitted ? (
                      <span className="risk-badge risk-ok"><CheckCircle2 className="w-3.5 h-3.5" /> Submitted</span>
                    ) : data.open && (
                      <button type="button" className="tdash-btn-ghost" aria-expanded={openId === c.offering._id} onClick={() => setOpenId(openId === c.offering._id ? null : c.offering._id)}>
                        {openId === c.offering._id ? 'Close' : 'Give feedback'}
                      </button>
                    )}
                  </div>
                  {c.submitted && (
                    <div className="mt-2">
                      {data.questions.map((q) => (
                        <div key={q.key} className="fb-question"><span className="text-sm">{q.text}</span><Stars value={c.response.ratings[q.key]} label={q.text} /></div>
                      ))}
                      {c.response.comment && <p className="fb-comment mt-2">{c.response.comment}</p>}
                    </div>
                  )}
                  {!c.submitted && openId === c.offering._id && data.open && (
                    <FeedbackForm course={c} questions={data.questions} onDone={() => { setOpenId(null); load(); }} />
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}

const TEACHER_LINKS = [{ to: '/teacher/feedback', label: 'Course Feedback', icon: <MessageSquareQuote className="w-4 h-4" /> }];

export function TeacherFeedbackPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const latest = useLatest();
  const load = useCallback(() => { setErr(''); latest(ins.teacherFeedback()).then(setData).catch((e) => setErr(friendlyError(e))); }, [latest]);
  useEffect(() => { load(); }, [load]);

  return (
    <AppShell kicker="Teacher" title="Course Feedback" subtitle="Anonymous feedback from your students. Results show once enough students have answered." links={TEACHER_LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <div className="gpa-hero mb-3">
            <div className="gpa-figure"><p>Overall score</p><p className="gpa-big">{data.overall.locked ? '—' : `${data.overall.score.toFixed(2)} / 5`}</p></div>
            <div className="gpa-figure"><p>Responses</p><p className="gpa-big">{data.offerings.reduce((n, o) => n + o.count, 0)}</p></div>
            <div className="gpa-figure"><p>Feedback is</p><p className="gpa-big">{data.open ? 'Open' : 'Closed'}</p></div>
          </div>
          {data.offerings.length === 0 ? <EmptyState title="No classes">Your classes appear here.</EmptyState> : (
            <div className="risk-grid">
              {data.offerings.map((o) => (
                <article key={o.offering._id} className="feham-card p-3 grid gap-2 content-start">
                  <div>
                    <p className="font-semibold text-sm">{o.offering.code} {o.offering.title}</p>
                    <p className="text-xs text-gray-500">{o.offering.section} · {o.offering.semester} · {o.count} of {o.enrolled} students answered</p>
                  </div>
                  {o.locked ? (
                    <p className="text-sm text-gray-600"><Lock className="w-4 h-4 inline" /> Results appear after {data.minResponses} responses, so no answer can be traced to a student.</p>
                  ) : (
                    <>
                      <p className="text-lg font-bold">{o.score.toFixed(2)} <span className="text-xs font-normal text-gray-500">/ 5 average</span></p>
                      <Bars questions={data.questions} averages={o.averages} />
                      {o.comments.length > 0 && (
                        <details>
                          <summary className="text-sm font-semibold cursor-pointer">{o.comments.length} comment{o.comments.length === 1 ? '' : 's'}</summary>
                          <div className="grid gap-1.5 mt-2">{o.comments.map((c, i) => <p key={i} className="fb-comment">{c}</p>)}</div>
                        </details>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
