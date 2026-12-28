/**
 * Early warning (at-risk students).
 * - Student: "Academic Standing": their own courses with attendance, coursework and scores, why a course is
 *   flagged and what to do about it.
 * - Teacher: "At-Risk Students": flagged students of their own classes, with a warning they can send in-app.
 * The server computes every number from live data and checks ownership; these pages only display it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BellRing, CalendarCheck, CheckCircle2, ClipboardList, GraduationCap, ShieldAlert } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import { useLatest } from '../lib/attendanceStore';
import * as ins from '../lib/insightStore';

export function RiskBadge({ level }) {
  return <span className={`risk-badge ${ins.RISK_STYLE[level] || ''}`}>{ins.RISK_LABEL[level] || level}</span>;
}

function Meter({ percent, threshold }) {
  const v = percent ?? 0;
  return (
    <div className="att-meter" role="img" aria-label={percent === null ? 'No classes yet' : `${percent}%`}>
      <span className={`att-meter-fill ${percent !== null && percent < threshold ? 'is-short' : ''}`} style={{ width: `${Math.min(100, v)}%` }} />
      <span className="att-meter-line" style={{ left: `${threshold}%` }} title={`Required ${threshold}%`} />
    </div>
  );
}

export function Reasons({ reasons }) {
  if (!reasons?.length) return <p className="text-xs text-gray-500">Nothing to flag.</p>;
  return (
    <ul className="risk-reasons">
      {reasons.map((r) => <li key={r.text} className={r.serious ? 'is-serious' : ''}>{r.text}</li>)}
    </ul>
  );
}

function advice(c, policy) {
  const out = [];
  if (c.attendance.recoverIn > 0) out.push(`Attend the next ${c.attendance.recoverIn} class${c.attendance.recoverIn === 1 ? '' : 'es'} without an absence to get back to ${policy.threshold}%.`);
  if (c.coursework.missed > 0) out.push('Ask your teacher whether the missed work can still be submitted.');
  if (c.average !== null && c.reasons.some((r) => r.text.startsWith('Average'))) out.push('Review the graded work and quizzes, and ask for help early.');
  return out;
}

const STUDENT_LINKS = [
  { to: '/student/standing', label: 'Academic Standing', icon: <ShieldAlert className="w-4 h-4" /> },
  { to: '/student/attendance', label: 'Attendance', icon: <CalendarCheck className="w-4 h-4" /> },
  { to: '/student/exams', label: 'Exams & Results', icon: <GraduationCap className="w-4 h-4" /> },
];

export function StudentStandingPage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const latest = useLatest();
  const load = useCallback(() => { setErr(''); latest(ins.myStanding()).then(setData).catch((e) => setErr(friendlyError(e))); }, [latest]);
  useEffect(() => { load(); }, [load]);

  return (
    <AppShell kicker="Student" title="Academic Standing" subtitle="An early warning from your attendance, coursework and scores, so you can catch up in time." links={STUDENT_LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <div className={`risk-hero feham-card p-4 mb-3 ${ins.RISK_STYLE[data.level]}`}>
            <div className="risk-hero-icon" aria-hidden="true">{data.level === 'OK' ? <CheckCircle2 /> : <AlertTriangle />}</div>
            <div className="risk-hero-text">
              <p className="text-xs text-gray-500">Overall</p>
              <p className="risk-hero-title">
                {data.level === 'High' ? 'Some courses need attention now' : data.level === 'Watch' ? 'Keep an eye on a few courses' : 'You are on track in every course'}
              </p>
              <p className="text-xs text-gray-600 mt-1">
                Flagged when attendance is under {data.policy.threshold}%, the average score is under {data.passing}%, or due assignments are missed.
              </p>
            </div>
            <div className="risk-counts">
              {ins.RISK_LEVELS.map((l) => <span key={l} className={`risk-count ${ins.RISK_STYLE[l]}`}><strong>{data.counts[l]}</strong> {ins.RISK_LABEL[l]}</span>)}
            </div>
          </div>
          {data.courses.length === 0 ? <EmptyState title="No courses">Your enrolled courses appear here.</EmptyState> : (
            <div className="risk-grid">
              {data.courses.map((c) => {
                const tips = advice(c, data.policy);
                return (
                  <article key={c.offering._id} className={`feham-card p-3 risk-card ${ins.RISK_STYLE[c.level]}`}>
                    <div className="flex justify-between gap-2 items-start">
                      <div className="min-w-0">
                        <Link to={`/student/courses/${c.offering._id}`} className="font-semibold text-sm hover:underline">{c.offering.code} {c.offering.title}</Link>
                        <p className="text-xs text-gray-500">{c.offering.teacher?.name || 'Teacher not allocated'} · {c.offering.section}</p>
                      </div>
                      <RiskBadge level={c.level} />
                    </div>
                    <dl className="risk-stats">
                      <div><dt>Attendance</dt><dd>{ins.pct(c.attendance.percent)}</dd></div>
                      <div><dt>Work submitted</dt><dd>{c.coursework.due ? `${c.coursework.submitted}/${c.coursework.due}` : '—'}</dd></div>
                      <div><dt>Average score</dt><dd>{ins.pct(c.average)}</dd></div>
                    </dl>
                    {c.attendance.percent !== null && <Meter percent={c.attendance.percent} threshold={data.policy.threshold} />}
                    <p className="text-xs text-gray-500 mt-1">
                      {c.attendance.held ? `${c.attendance.held} classes held` : 'No classes counted yet'} · assignments {ins.pct(c.scores.assignment)} · quizzes {ins.pct(c.scores.quiz)} · exams {ins.pct(c.scores.exam)}
                    </p>
                    <Reasons reasons={c.reasons} />
                    {tips.length > 0 && <ul className="risk-tips">{tips.map((x) => <li key={x}>{x}</li>)}</ul>}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}

const TEACHER_LINKS = [
  { to: '/teacher/at-risk', label: 'At-Risk Students', icon: <ShieldAlert className="w-4 h-4" /> },
  { to: '/teacher/attendance', label: 'Attendance', icon: <CalendarCheck className="w-4 h-4" /> },
  { to: '/teacher/class-reports', label: 'Class Reports', icon: <ClipboardList className="w-4 h-4" /> },
];

export function TeacherAtRiskPage() {
  const [offeringId, setOfferingId] = useState('');
  const [level, setLevel] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const latest = useLatest();
  const load = useCallback(() => {
    setErr('');
    latest(ins.teacherWatch({ offeringId, level })).then((d) => { setData(d); setPicked(new Set()); }).catch((e) => setErr(friendlyError(e)));
  }, [offeringId, level, latest]);
  useEffect(() => { load(); }, [load]);

  const rowKey = (r) => `${r.student._id}|${r.offering._id}`;
  const warnable = useMemo(() => (data?.students || []).filter((r) => r.level !== 'OK'), [data]);
  const toggle = (k) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const allPicked = warnable.length > 0 && warnable.every((r) => picked.has(rowKey(r)));

  async function warn() {
    const byOffering = new Map();
    for (const r of warnable) if (picked.has(rowKey(r))) byOffering.set(r.offering._id, [...(byOffering.get(r.offering._id) || []), r.student._id]);
    if (!byOffering.size) return;
    setBusy(true); setNote('');
    try {
      let sent = 0; let already = 0;
      for (const [id, ids] of byOffering) { const res = await ins.sendWarnings(id, ids); sent += res.sent; already += res.alreadyWarnedToday; }
      setNote(`Warning sent to ${sent} student${sent === 1 ? '' : 's'}${already ? `; ${already} already warned today` : ''}.`);
      setPicked(new Set());
    } catch (e) { setNote(friendlyError(e)); } finally { setBusy(false); }
  }

  return (
    <AppShell kicker="Teacher" title="At-Risk Students" subtitle="Students of your classes whose attendance, coursework or scores need attention." links={TEACHER_LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <div className="risk-offerings mb-3" role="tablist" aria-label="Class">
            <button type="button" role="tab" aria-selected={!offeringId} className={`risk-offering ${!offeringId ? 'is-on' : ''}`} onClick={() => setOfferingId('')}>
              <strong>All classes</strong>
              <span>{data.offerings.reduce((n, o) => n + o.counts.High, 0)} at risk · {data.offerings.reduce((n, o) => n + o.counts.Watch, 0)} watch</span>
            </button>
            {data.offerings.map((o) => (
              <button key={o._id} type="button" role="tab" aria-selected={offeringId === String(o._id)} className={`risk-offering ${offeringId === String(o._id) ? 'is-on' : ''}`} onClick={() => setOfferingId(String(o._id))}>
                <strong>{o.code} · {o.section}</strong>
                <span>{o.counts.High} at risk · {o.counts.Watch} watch · {o.students} students</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 items-center mb-3">
            <div className="feham-tabs" role="tablist" aria-label="Level">
              {[['', 'Flagged'], ['High', 'At risk'], ['Watch', 'Watch'], ['OK', 'On track']].map(([k, l]) => (
                <button key={k || 'all'} type="button" role="tab" aria-selected={level === k} className="feham-tab" onClick={() => setLevel(k)}>{l}</button>
              ))}
            </div>
            <button type="button" className="feham-btn ml-auto" disabled={busy || !picked.size} onClick={warn}>
              <BellRing className="w-4 h-4" /> {busy ? 'Sending…' : `Send warning${picked.size ? ` (${picked.size})` : ''}`}
            </button>
          </div>
          {note && <p className="feham-alert mb-3" role="status">{note}</p>}
          {data.students.length === 0 ? (
            <EmptyState title={level === 'OK' ? 'No students here' : 'No flagged students'}>
              {level === 'OK' ? 'Nobody is in this group.' : `Every student is above ${data.policy.threshold}% attendance and ${data.passing}% average, with no missed work.`}
            </EmptyState>
          ) : (
            <div className="feham-card p-0 overflow-x-auto">
              <table className="att-table risk-table">
                <thead>
                  <tr>
                    <th className="w-8">
                      <input type="checkbox" aria-label="Select all flagged" checked={allPicked} disabled={!warnable.length}
                        onChange={() => setPicked(allPicked ? new Set() : new Set(warnable.map(rowKey)))} />
                    </th>
                    <th>Student</th><th>Class</th><th>Attendance</th><th>Work</th><th>Average</th><th>Why</th><th>Level</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((r) => (
                    <tr key={rowKey(r)}>
                      <td>{r.level !== 'OK' && <input type="checkbox" aria-label={`Select ${r.student.name}`} checked={picked.has(rowKey(r))} onChange={() => toggle(rowKey(r))} />}</td>
                      <td><p className="font-semibold">{r.student.name}</p><p className="text-xs text-gray-500">{r.student.rollNumber}</p></td>
                      <td className="whitespace-nowrap">{r.offering.code} · {r.offering.section}</td>
                      <td>{ins.pct(r.attendance.percent)}</td>
                      <td>{r.coursework.due ? `${r.coursework.submitted}/${r.coursework.due}` : '—'}</td>
                      <td>{ins.pct(r.average)}</td>
                      <td className="min-w-[14rem]"><Reasons reasons={r.reasons} /></td>
                      <td><RiskBadge level={r.level} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
