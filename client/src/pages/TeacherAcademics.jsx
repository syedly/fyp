/**
 * Teacher: official timetable (weekly, upcoming days, free slots, makeup classes), syllabus progress and makeup class
 * applications with attendance and completion (spec v2 Phase 9). Teachers never place classes on the timetable
 * themselves: they apply for makeup classes and the timetable office books them.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import WeekGrid, { MakeupBadge, StatusTag, ProgressBar } from '../components/timetable/WeekGrid';
import ClassPlan from '../components/timetable/ClassPlan';
import ClassProgress from '../components/timetable/ClassProgress';
import CancelledList, { cancelledOfTimetable, cancelledRow } from '../components/makeup/CancelledList';
import { friendlyError } from '../lib/api';
import * as tt from '../lib/timetableStore';

function Head({ title, lead, actions }) {
  return (
    <div className="tdash-page-head">
      <div><h1 className="tdash-page-title">{title}</h1>{lead && <p className="tdash-lead">{lead}</p>}</div>
      {actions && <div className="tdash-page-actions">{actions}</div>}
    </div>
  );
}

/** "Class 5 of 14 this week · before the midterms" for each current semester, or the exam period / start date. */
export function WeekBanner({ semesters }) {
  if (!semesters?.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mb-3">
      {semesters.map((s) => (
        <span key={s._id} className="tt-chip">
          <strong>{s.name}</strong>{s.current ? ` · Class ${s.current.week} of ${s.current.totalWeeks} this week · ${s.current.period === 'Midterm' ? 'before the midterms' : 'before the finals'}` : ` · ${s.stage || 'outside the teaching weeks'}`}
        </span>
      ))}
    </div>
  );
}

/** Makeup sessions of the current week placed on their weekday. */
function thisWeek(makeup) {
  const today = new Date(`${tt.isoToday()}T00:00:00Z`);
  const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  const from = monday.toISOString().slice(0, 10);
  const to = sunday.toISOString().slice(0, 10);
  return makeup.filter((m) => m.date >= from && m.date <= to && m.status !== 'Cancelled');
}

/** Upcoming 7 days grouped by date (regular classes cancelled by a holiday are shown struck through). */
export function UpcomingList({ items }) {
  const byDate = items.reduce((acc, x) => { (acc[x.date] ||= []).push(x); return acc; }, {});
  const dates = Object.keys(byDate).sort();
  if (!dates.length) return <p className="text-sm tdash-muted">No classes in the next 7 days.</p>;
  return (
    <div className="space-y-3">
      {dates.map((d) => (
        <div key={d}>
          <h3 className="text-sm font-bold mb-1">{d === tt.isoToday() ? 'Today' : tt.fmtDate(d)}</h3>
          <ul className="space-y-1">
            {byDate[d].map((x) => (
              <li key={`${x.kind}-${x._id}-${d}`} className={`text-sm flex flex-wrap gap-2 items-center ${x.cancelledFor ? 'line-through opacity-60' : ''}`}>
                <span className="font-semibold whitespace-nowrap">{x.time}</span>
                <span>{x.course.code} {x.course.title}{x.classNo ? <span className="tdash-muted text-xs"> · class {x.classNo}</span> : null}</span>
                <span className="tdash-muted text-xs">Room {x.room?.roomNumber} {x.sections?.length ? `· ${x.sections.join(' + ')}` : ''} {x.teacher?.name ? `· ${x.teacher.name}` : ''}</span>
                {x.kind === 'makeup' && <MakeupBadge />}
                {x.cancelledFor && <span className="tt-tag tt-gray no-underline">{x.cancelledFor}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The 14 dated classes of one of the listed courses. */
export function CoursePlans({ items }) {
  const list = items.filter((x, i, all) => all.findIndex((y) => y.offeringId === x.offeringId) === i);
  const [id, setId] = useState('');
  const open = id || list[0]?.offeringId;
  if (!open) return <EmptyState title="No classes on the timetable yet">The 14 dates of a course appear once its class has a time.</EmptyState>;
  return (
    <div className="tdash-card">
      <label className="text-xs font-semibold block mb-3">Course
        <select className="feham-field" value={open} onChange={(e) => setId(e.target.value)}>
          {list.map((x) => <option key={x.offeringId} value={x.offeringId}>{x.course.code} {x.course.title}{x.sections?.length ? ` · ${x.sections.join(' + ')}` : ''}</option>)}
        </select>
      </label>
      <ClassPlan offeringId={open} />
    </div>
  );
}

/* ───────── Timetable ───────── */

export function TeacherOfficialTimetablePage() {
  const { courses } = useTeacherCourses();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('week');
  const load = useCallback(() => { setErr(''); tt.myTimetable().then(setData).catch((e) => setErr(friendlyError(e))); }, []);
  useEffect(() => { load(); }, [load]);
  const todayDay = new Date().getDay();
  const days = useMemo(() => {
    const set = new Set([1, 2, 3, 4, 5, 6]);
    (data?.regular || []).forEach((r) => set.add(r.day));
    return [1, 2, 3, 4, 5, 6, 0].filter((d) => set.has(d));
  }, [data]);
  return (
    <TeacherDashLayout courses={courses}>
      <Head
        title="Timetable"
        lead="Your official classes, set by the timetable office. Makeup classes are marked MAKEUP CLASS. Need extra classes? Apply for a makeup class."
        actions={<Link to="/teacher/makeup" className="tdash-btn-primary">Makeup class requests</Link>}
      />
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <WeekBanner semesters={data.semesters} />
          <div className="feham-tabs mb-3" role="tablist">
            {[['week', 'Weekly'], ['day', 'Today & upcoming'], ['plan', '14 classes'], ['cancelled', `Cancelled (${data.cancelled.length})`], ['free', 'Free slots'], ['makeup', `Makeup classes (${data.makeup.length})`]].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          {tab === 'week' && (data.regular.length || data.makeup.length ? <div className="tdash-card"><WeekGrid items={[...data.regular, ...thisWeek(data.makeup)]} days={days} highlightDay={todayDay} /></div>
            : <EmptyState title="No classes on the timetable yet">When the timetable office schedules your course offerings they appear here.</EmptyState>)}
          {tab === 'day' && <div className="tdash-card"><UpcomingList items={data.upcoming} /></div>}
          {tab === 'plan' && <CoursePlans items={data.regular} />}
          {tab === 'cancelled' && <div className="tdash-card"><CancelledList items={cancelledOfTimetable(data)} empty="None of your classes was cancelled in the last two weeks or the days to come." /></div>}
          {tab === 'free' && (
            <div className="tdash-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left tdash-muted border-b"><th className="py-1">Day</th><th>Shift</th><th>Free slots</th></tr></thead>
                <tbody>{(data.free || []).map((d) => (
                  <tr key={`${d.shift}-${d.day}`} className="border-b"><td className="py-1">{d.name}</td><td>{d.shift}</td><td>{d.free.length ? d.free.map((s) => `${s.label} (${s.time})`).join(', ') : <span className="tdash-muted">None</span>}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {tab === 'makeup' && <MakeupSessionsList items={data.makeup} onChanged={load} />}
        </>
      )}
    </TeacherDashLayout>
  );
}

/* ───────── Syllabus ───────── */

export function TeacherSyllabusPage() {
  const { courses } = useTeacherCourses();
  const [list, setList] = useState(null);
  const [open, setOpen] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(() => tt.mySyllabus().then((d) => { setList(d.items || []); setOpen((o) => o || d.items?.[0]?.offeringId || ''); }).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  return (
    <TeacherDashLayout courses={courses}>
      <Head title="Course Syllabus" lead="Mark each topic as you teach it. The completion percentage is worked out automatically and is visible to your students, coordinator and admin." />
      <ErrorState message={err} />
      {!list ? !err && <LoadingState /> : list.length === 0 ? <EmptyState title="No assigned courses">Courses allocated to you this semester appear here.</EmptyState> : (
        <>
          <div className="tdash-card mb-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left tdash-muted border-b"><th className="py-1">Course</th><th>Section</th><th>Progress</th><th /></tr></thead>
              <tbody>{list.map((o) => (
                <tr key={o.offeringId} className={`border-b ${open === o.offeringId ? 'bg-teal-50' : ''}`}>
                  <td className="py-1"><strong>{o.course.code}</strong> {o.course.title}</td><td>{o.section}</td><td><ProgressBar stats={o} /></td>
                  <td><button type="button" className="tdash-btn-ghost" onClick={() => setOpen(o.offeringId)}>Open</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {open && <SyllabusDetail key={open} offeringId={open} onChanged={load} />}
        </>
      )}
    </TeacherDashLayout>
  );
}

/** Syllabus of one offering; editable for its teacher, read-only for everyone else. */
export function SyllabusDetail({ offeringId, onChanged }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { tt.offeringSyllabus(offeringId).then(setData).catch((e) => setErr(friendlyError(e))); }, [offeringId]);
  async function change(topicId, status) {
    try {
      const res = await tt.setTopic(offeringId, topicId, status);
      setData((d) => ({ ...d, stats: res.stats, chapters: d.chapters.map((c) => ({ ...c, topics: c.topics.map((x) => (x._id === topicId ? { ...x, status } : x)) })) }));
      onChanged?.();
    } catch (e) { setErr(friendlyError(e)); }
  }
  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  const s = data.stats;
  return (
    <div className="tdash-card">
      <div className="flex flex-wrap justify-between gap-2 mb-2">
        <div><h2 className="font-bold">{data.course.code} {data.course.title}</h2><p className="text-xs tdash-muted">{data.offering.teacher} · {data.offering.section}</p></div>
        <dl className="flex gap-4 text-sm"><div><dt className="tdash-muted text-xs">Total topics</dt><dd className="font-bold">{s.total}</dd></div><div><dt className="tdash-muted text-xs">Completed</dt><dd className="font-bold">{s.completed}</dd></div><div><dt className="tdash-muted text-xs">Remaining</dt><dd className="font-bold">{s.remaining}</dd></div><div><dt className="tdash-muted text-xs">Completion</dt><dd className="font-bold text-teal-700">{s.percent}%</dd></div></dl>
      </div>
      <ProgressBar stats={s} />
      {data.course.description && <p className="text-sm mt-3">{data.course.description}</p>}
      {data.course.objectives && <p className="text-sm mt-2"><strong>Objectives:</strong> {data.course.objectives}</p>}
      {data.course.learningOutcomes?.length > 0 && <div className="text-sm mt-2"><strong>Learning outcomes:</strong><ul className="list-disc pl-5">{data.course.learningOutcomes.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {data.chapters.length === 0 && <p className="text-sm tdash-muted mt-3">The admin has not added this course's syllabus yet.</p>}
      {data.chapters.map((c, i) => (
        <div key={c._id} className="mt-3">
          <h3 className="font-semibold text-sm">Chapter {i + 1}: {c.title}</h3>
          <ul className="mt-1 space-y-1">
            {c.topics.map((x) => (
              <li key={x._id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1 min-w-[12rem]">{x.title}{x.week ? <span className="tdash-muted text-xs"> · week {x.week}</span> : null}{x.inMakeup ? <span className="ml-1"><MakeupBadge>covered in makeup</MakeupBadge></span> : null}</span>
                {data.canEdit ? (
                  <select className="feham-field !w-auto" value={x.status} onChange={(e) => change(x._id, e.target.value)} aria-label={`Status of ${x.title}`}>
                    <option>Not Started</option><option>In Progress</option><option>Completed</option>
                  </select>
                ) : <StatusTag status={x.status} />}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {data.course.weeklyPlan && <><h3 className="font-semibold text-sm mt-3">Weekly teaching plan</h3><p className="text-sm whitespace-pre-line">{data.course.weeklyPlan}</p></>}
      {data.course.recommendedBooks && <><h3 className="font-semibold text-sm mt-3">Recommended books</h3><p className="text-sm whitespace-pre-line">{data.course.recommendedBooks}</p></>}
      {data.course.assessmentCriteria && <><h3 className="font-semibold text-sm mt-3">Assessment criteria</h3><p className="text-sm whitespace-pre-line">{data.course.assessmentCriteria}</p></>}
      {data.course.practicalWork && <><h3 className="font-semibold text-sm mt-3">Assignments and practical work</h3><p className="text-sm whitespace-pre-line">{data.course.practicalWork}</p></>}
    </div>
  );
}

/* ───────── Makeup classes ───────── */

const REASONS = ['Syllabus behind', 'Missed classes', 'More time needed', 'Holidays', 'Cancelled lectures', 'Other'];

export function TeacherMakeupPage() {
  const { courses } = useTeacherCourses();
  const [ctx, setCtx] = useState(null);
  const [shifts, setShifts] = useState(null);
  const [requests, setRequests] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [missed, setMissed] = useState(null);
  const [progress, setProgress] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    tt.listMakeup().then((d) => setRequests(d.items || [])).catch((e) => setErr(friendlyError(e)));
    tt.listSessions().then((d) => setSessions(d.items || [])).catch(() => {});
    tt.listMissed({ limit: 100 }).then((d) => setMissed(d.items || [])).catch(() => setMissed([]));
    tt.progress().then((d) => setProgress(d.items || [])).catch(() => setProgress([]));
  }, []);
  useEffect(() => {
    tt.makeupContext().then(setCtx).catch((e) => setErr(friendlyError(e)));
    tt.slots().then((d) => setShifts(d.shifts)).catch(() => {});
    load();
  }, [load]);

  const offering = ctx?.offerings.find((o) => o._id === form?.offeringId);
  const blocks = shifts?.[offering?.shift || 'Regular']?.slots || [];
  function start() {
    const o = ctx?.offerings[0];
    setForm({ offeringId: o?._id || '', reasonType: 'Syllabus behind', reason: '', classesRequired: 1, estimatedHours: 3, mode: 'One-time', preferredDays: [], preferredSlots: [], remarks: '', totalTopics: o?.syllabus.total || 0, completedTopics: o?.syllabus.completed || 0 });
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const body = { ...form, classesRequired: Number(form.classesRequired), estimatedHours: Number(form.estimatedHours) || 0, totalTopics: Number(form.totalTopics) || 0, completedTopics: Number(form.completedTopics) || 0 };
      const res = await tt.createMakeup(body);
      setMsg(`Application ${res.item.requestNo} submitted to your Department Coordinator / the timetable office.`);
      setForm(null);
      load();
    } catch (e2) { setMsg(friendlyError(e2)); } finally { setBusy(false); }
  }

  return (
    <TeacherDashLayout courses={courses}>
      <Head title="Makeup Class Requests" lead="Apply for extra classes when the syllabus cannot be finished in the scheduled lectures. After approval the timetable office books the sessions; you then take attendance and record the topics covered." actions={!form && <button type="button" className="tdash-btn-primary" onClick={start} disabled={!ctx?.offerings.length}>New application</button>} />
      <ErrorState message={err} />
      {msg && <p className="feham-alert mb-3" role="status">{msg}</p>}
      {form && ctx && (
        <form className="tdash-card mb-4" onSubmit={submit}>
          <h2 className="font-bold mb-2">Makeup class application</h2>
          <div className="grid sm:grid-cols-4 gap-2 text-sm mb-3">
            <div><span className="tdash-muted text-xs block">Teacher</span>{ctx.teacher.name}</div>
            <div><span className="tdash-muted text-xs block">Teacher ID</span>{ctx.teacher.teacherId}</div>
            <div><span className="tdash-muted text-xs block">Faculty</span>{ctx.teacher.faculty || '—'}</div>
            <div><span className="tdash-muted text-xs block">Department</span>{ctx.teacher.department || '—'}</div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs">Course / subject
              <select className="feham-field" value={form.offeringId} onChange={(e) => { const o = ctx.offerings.find((x) => x._id === e.target.value); setForm({ ...form, offeringId: e.target.value, totalTopics: o?.syllabus.total || 0, completedTopics: o?.syllabus.completed || 0, preferredSlots: [] }); }} required>
                {ctx.offerings.map((o) => <option key={o._id} value={o._id}>{o.course.code} {o.course.title} · {o.sections.join(' + ')}</option>)}
              </select>
            </label>
            <div className="text-xs"><span className="block">Program · semester · section</span><p className="text-sm mt-1">{offering ? [offering.program, offering.semester, offering.sections.join(' + ')].filter(Boolean).join(' · ') : '—'}</p></div>
            <label className="text-xs">Total syllabus topics<input className="feham-field" type="number" min="0" value={form.totalTopics} readOnly={!!offering?.syllabus.total} onChange={(e) => setForm({ ...form, totalTopics: e.target.value })} /></label>
            <label className="text-xs">Completed topics<input className="feham-field" type="number" min="0" value={form.completedTopics} readOnly={!!offering?.syllabus.total} onChange={(e) => setForm({ ...form, completedTopics: e.target.value })} /></label>
            <p className="text-xs sm:col-span-2 tdash-muted">Remaining topics: <strong>{Math.max(0, Number(form.totalTopics) - Number(form.completedTopics))}</strong>{offering?.syllabus.total ? ' (taken from your syllabus progress)' : ' (no syllabus yet: enter your own figures)'}</p>
            <label className="text-xs">Reason
              <select className="feham-field" value={form.reasonType} onChange={(e) => setForm({ ...form, reasonType: e.target.value })}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
            </label>
            <label className="text-xs">Type
              <select className="feham-field" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}><option>One-time</option><option>Multiple</option><option>Weekly recurring</option></select>
            </label>
            <label className="text-xs sm:col-span-2">Reason for the makeup class<textarea className="feham-field" rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={5} maxLength={2000} /></label>
            <label className="text-xs">Additional classes required<input className="feham-field" type="number" min="1" max="50" value={form.classesRequired} onChange={(e) => setForm({ ...form, classesRequired: e.target.value })} required /></label>
            <label className="text-xs">Estimated teaching hours<input className="feham-field" type="number" min="0" max="200" step="0.5" value={form.estimatedHours} onChange={(e) => setForm({ ...form, estimatedHours: e.target.value })} /></label>
            <div className="text-xs sm:col-span-2">Preferred days
              <div className="tt-chip-row mt-1">{[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button key={d} type="button" className={`tt-chip ${form.preferredDays.includes(d) ? 'is-on' : ''}`} onClick={() => setForm({ ...form, preferredDays: form.preferredDays.includes(d) ? form.preferredDays.filter((x) => x !== d) : [...form.preferredDays, d] })}>{tt.DAY_SHORT[d]}</button>
              ))}</div>
            </div>
            <div className="text-xs sm:col-span-2">Preferred time slots
              <div className="tt-chip-row mt-1">{blocks.map((b) => (
                <button key={b.key} type="button" className={`tt-chip ${form.preferredSlots.includes(b.time) ? 'is-on' : ''}`} onClick={() => setForm({ ...form, preferredSlots: form.preferredSlots.includes(b.time) ? form.preferredSlots.filter((x) => x !== b.time) : [...form.preferredSlots, b.time] })}>{b.time}</button>
              ))}</div>
            </div>
            <label className="text-xs sm:col-span-2">Additional remarks<textarea className="feham-field" rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} maxLength={1000} /></label>
          </div>
          <div className="flex gap-2 mt-3"><button type="submit" className="tdash-btn-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</button><button type="button" className="tdash-btn-ghost" onClick={() => setForm(null)}>Cancel</button></div>
        </form>
      )}
      <div className="grid gap-3 lg:grid-cols-2 mb-4">
        <section className="tdash-card" aria-label="Class progress">
          <h2 className="font-bold mb-2">Regular classes of my courses</h2>
          {!progress ? <LoadingState /> : progress.length === 0 ? <p className="text-sm tdash-muted">No courses this term.</p> : (
            <ul className="space-y-3">{progress.map((p) => (
              <li key={p.offeringId}><p className="text-sm font-semibold">{p.course.code} {p.course.title} <span className="tdash-muted font-normal">{p.section}</span></p><ClassProgress summary={p.summary} /></li>
            ))}</ul>
          )}
        </section>
        <section className="tdash-card" aria-label="Cancelled classes">
          <h2 className="font-bold mb-2">Cancelled classes</h2>
          {!missed ? <LoadingState /> : <CancelledList items={missed.map(cancelledRow)} empty="None of your classes was cancelled." />}
          {missed?.some((m) => m.status === 'Makeup Required') && <p className="tdash-muted text-xs mt-2">The office schedules the makeup of a cancelled class; no application is needed. You are told as soon as it is booked.</p>}
        </section>
      </div>
      <h2 className="font-bold mb-2">My applications</h2>
      {!requests ? <LoadingState /> : requests.length === 0 ? <p className="text-sm tdash-muted mb-4">No applications yet.</p> : (
        <div className="tdash-card overflow-x-auto mb-4">
          <table className="w-full text-sm">
            <thead><tr className="text-left tdash-muted border-b"><th className="py-1">Application</th><th>Course</th><th>Asked</th><th>Status</th><th>Notes</th><th /></tr></thead>
            <tbody>{requests.map((r) => (
              <tr key={r._id} className="border-b align-top">
                <td className="py-1 whitespace-nowrap"><strong>{r.requestNo}</strong><div className="text-xs tdash-muted">{new Date(r.createdAt).toLocaleDateString()}</div></td>
                <td>{r.course.code} {r.course.title}<div className="text-xs tdash-muted">{r.sections.join(' + ')}</div></td>
                <td className="whitespace-nowrap">{r.classesRequired} · {r.mode}</td>
                <td><StatusTag status={r.status} /><div className="text-xs tdash-muted">{r.sessions.Scheduled} booked · {r.sessions.Completed} held</div></td>
                <td className="text-xs">{r.status === 'Rejected' ? `Rejected: ${r.decision.reason}` : r.review.remarks || r.decision.reason || '—'}</td>
                <td>{['Pending', 'Under Review', 'Approved'].includes(r.status) && <button type="button" className="tdash-btn-ghost" onClick={async () => { if (!window.confirm('Withdraw this application?')) return; try { await tt.cancelMakeup(r._id, 'Withdrawn by the teacher'); load(); } catch (e) { setMsg(friendlyError(e)); } }}>Withdraw</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <h2 className="font-bold mb-2">My makeup classes</h2>
      {!sessions ? <LoadingState /> : <MakeupSessionsList items={sessions} onChanged={load} />}
    </TeacherDashLayout>
  );
}

function MakeupSessionsList({ items, onChanged }) {
  const [open, setOpen] = useState(null);
  if (!items.length) return <p className="text-sm tdash-muted">No makeup classes scheduled.</p>;
  const today = tt.isoToday();
  return (
    <>
      <div className="tdash-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left tdash-muted border-b"><th className="py-1">Date</th><th>Time</th><th>Course</th><th>Room</th><th>Status</th><th /></tr></thead>
          <tbody>{items.map((s) => (
            <tr key={s._id} className="border-b">
              <td className="py-1 whitespace-nowrap">{tt.fmtDate(s.date)}</td><td className="whitespace-nowrap">{s.time}</td>
              <td>{s.course.code} {s.course.title} <MakeupBadge /></td><td>{s.room?.roomNumber}</td>
              <td><StatusTag status={s.status} />{s.attendanceTaken && <div className="text-xs tdash-muted">attendance taken</div>}</td>
              <td>{s.status !== 'Cancelled' && (s.date <= today ? <button type="button" className="tdash-btn-primary" onClick={() => setOpen(s._id)}>{s.status === 'Completed' ? 'View' : 'Attendance & complete'}</button> : <span className="text-xs tdash-muted">opens on the day</span>)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {open && <SessionWork id={open} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </>
  );
}

/** Teacher marks attendance, then completes the class with the syllabus topics it covered. */
export function SessionWork({ id, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [marks, setMarks] = useState({});
  const [topics, setTopics] = useState([]);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => tt.getSession(id).then((d) => {
    setData(d);
    setMarks(Object.fromEntries(d.students.map((s) => [s._id, s.status || 'Present'])));
    setTopics(d.topics.filter((x) => x.coveredHere).map((x) => x._id));
    setNotes(d.notes || '');
  }).catch((e) => setMsg(friendlyError(e))), [id]);
  useEffect(() => { load(); }, [load]);

  async function saveMarks() {
    setBusy(true);
    try {
      const res = await tt.saveAttendance(id, data.students.filter((s) => !s.locked).map((s) => ({ studentId: s._id, status: marks[s._id] })));
      setMsg(`Attendance saved · ${Object.entries(res.counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
      load();
    } catch (e) { setMsg(friendlyError(e)); } finally { setBusy(false); }
  }
  async function complete() {
    setBusy(true);
    try {
      const res = await tt.completeSession(id, { topicIds: topics, notes });
      setMsg(`Class completed · syllabus now ${res.syllabus.percent}% (${res.syllabus.completed}/${res.syllabus.total})`);
      load();
      onChanged?.();
    } catch (e) { setMsg(friendlyError(e)); } finally { setBusy(false); }
  }

  return (
    <div className="afac-modal-backdrop" role="presentation" onClick={onClose}>
      <div className="afac-modal acad-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <header className="afac-modal-head"><div><h2>Makeup class</h2>{data && <p className="tdash-muted text-xs">{data.item.course.code} {data.item.course.title} · {tt.fmtDate(data.item.date)} {data.item.time} · room {data.item.room?.roomNumber}</p>}</div><button type="button" className="tdash-btn-ghost" onClick={onClose}>Close</button></header>
        <div className="afac-modal-body">
          {!data ? <LoadingState /> : (
            <>
              {msg && <p className="feham-alert mb-2" role="status">{msg}</p>}
              <h3 className="font-semibold text-sm mb-1">Attendance ({data.students.length} enrolled)</h3>
              <ul className="space-y-1 mb-3">
                {data.students.map((s) => (
                  <li key={s._id} className="flex flex-wrap items-center justify-between gap-2 text-sm border-b pb-1">
                    <span>{s.name} <span className="tdash-muted text-xs">{s.registrationNo}</span></span>
                    {s.locked ? (
                      <span className="text-right"><StatusTag status={s.status} />
                        <span className="block text-xs tdash-muted">{s.locked === 'leave' ? `${s.leave?.type}: ${s.leave?.reason}` : `Set by the Super Admin: ${s.override?.reason || ''}`}</span>
                      </span>
                    ) : (
                      <span className="tt-chip-row">{['Present', 'Late', 'Absent'].map((st) => (
                        <button key={st} type="button" disabled={!data.canEdit || data.item.status === 'Completed'} className={`tt-chip ${marks[s._id] === st ? 'is-on' : ''}`} onClick={() => setMarks({ ...marks, [s._id]: st })}>{st}</button>
                      ))}</span>
                    )}
                  </li>
                ))}
              </ul>
              {data.canEdit && data.item.status === 'Scheduled' && <button type="button" className="tdash-btn-ghost mb-3" disabled={busy || !data.students.length} onClick={saveMarks}>Save attendance</button>}
              <h3 className="font-semibold text-sm mb-1">Syllabus topics covered in this class</h3>
              {data.topics.length === 0 ? <p className="text-sm tdash-muted">This course has no syllabus topics yet.</p> : (
                <ul className="space-y-0.5 mb-2 max-h-60 overflow-y-auto">{data.topics.map((x) => (
                  <li key={x._id} className="text-sm">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" disabled={!data.canEdit || data.item.status === 'Completed'} checked={topics.includes(x._id)} onChange={(e) => setTopics(e.target.checked ? [...topics, x._id] : topics.filter((y) => y !== x._id))} />
                      <span>{x.chapter}: {x.title}</span> <StatusTag status={x.status} />
                    </label>
                  </li>
                ))}</ul>
              )}
              <label className="text-xs block mb-2">Notes<textarea className="feham-field" rows={2} value={notes} disabled={!data.canEdit || data.item.status === 'Completed'} onChange={(e) => setNotes(e.target.value)} maxLength={1000} /></label>
              {data.canEdit && data.item.status === 'Scheduled' && <button type="button" className="tdash-btn-primary" disabled={busy || !data.item.attendanceTaken} title={data.item.attendanceTaken ? '' : 'Save attendance first'} onClick={complete}>Mark class completed</button>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
