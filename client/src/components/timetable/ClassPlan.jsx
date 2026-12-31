/**
 * The teaching plan of a term: classes 1–7, midterm exams, classes 8–14, final exams.
 * TermPlanStrip shows the four periods of a term; ClassPlan shows the 14 dated classes of one course.
 */
import { useEffect, useState } from 'react';
import { friendlyError } from '../../lib/api';
import { classPlan, fmtDate } from '../../lib/timetableStore';
import { StatusTag } from './WeekGrid';
import ClassProgress from './ClassProgress';

const span = (a, b) => `${fmtDate(a)} – ${fmtDate(b)}`;

export function TermPlanStrip({ plan, title }) {
  if (!plan?.weeks?.length) return null;
  const half = plan.midtermEndWeek ?? plan.beforeMids;
  const total = plan.totalWeeks ?? plan.totalClasses;
  const first = plan.weeks.slice(0, half);
  const second = plan.weeks.slice(half);
  const mid = plan.midtermExam || plan.midterm;
  const fin = plan.finalExam || plan.final;
  const parts = [
    { key: 'a', label: `Classes 1–${half}`, dates: span(first[0].from, first.at(-1).to) },
    { key: 'mid', label: 'Midterm exams', dates: span(mid.start, mid.end), exam: true, planned: mid.planned },
    ...(second.length ? [{ key: 'b', label: `Classes ${half + 1}–${total}`, dates: span(second[0].from, second.at(-1).to) }] : []),
    { key: 'fin', label: 'Final exams', dates: span(fin.start, fin.end), exam: true, planned: fin.planned },
  ];
  return (
    <section className="tplan" aria-label="Teaching plan of the term">
      {title && <h3 className="tplan-title">{title} <span>one class a week per course, {total} in all</span></h3>}
      <ol className="tplan-strip">
        {parts.map((p) => (
          <li key={p.key} className={p.exam ? 'is-exam' : ''}>
            <strong>{p.label}</strong>
            <span>{p.dates}</span>
            {p.planned && <em>planned, dates not set yet</em>}
          </li>
        ))}
      </ol>
      {(plan.problems || []).map((m) => <p key={m} className="tplan-problem" role="alert">{m}</p>)}
      {(plan.notes || []).map((m) => <p key={m} className="tplan-note">{m}</p>)}
    </section>
  );
}

/** A cancelled class is grey-red like a holiday; a passed class without a register is "Not marked". */
function StateTag({ c }) {
  if (c.state === 'Cancelled') return <span className="tt-tag tt-red">Cancelled</span>;
  if (c.state !== 'Scheduled') return <StatusTag status={c.state} />;
  if (c.today) return <span className="tt-tag tt-teal">Today</span>;
  if (c.notMarked) return <span className="tt-tag tt-amber" title="The date has passed but the attendance register is not submitted">Not marked</span>;
  return <span className="tt-tag tt-gray">Scheduled</span>;
}

function Half({ title, classes, action }) {
  return (
    <div>
      <h4>{title}</h4>
      <ol className="cplan-list">
        {classes.map((c) => (
          <li key={c.number} className={c.today ? 'is-today' : ''}>
            <b>Class {c.number}</b>
            <span>{fmtDate(c.date)}</span>
            <span className="cplan-tags"><StateTag c={c} />{c.makeup && <StatusTag status={c.makeup} />}</span>
            {c.reason && <small>{c.reason}</small>}
            {c.makeupClass && <small className="is-makeup">Makeup: {fmtDate(c.makeupClass.date)}, {c.makeupClass.time}{c.makeupClass.room ? `, room ${c.makeupClass.room}` : ''}</small>}
            {action?.(c)}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** `action(class)`: extra buttons of one class (the office: cancel a class). `version`: change it to load the plan again. */
export default function ClassPlan({ offeringId, action, version = 0 }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    setData(null); setErr('');
    classPlan(offeringId).then((d) => alive && setData(d)).catch((e) => alive && setErr(friendlyError(e)));
    return () => { alive = false; };
  }, [offeringId, version]);
  if (err) return <p className="text-sm text-red-700" role="alert">{err}</p>;
  if (!data) return <p className="tdash-muted text-sm">Loading the class plan…</p>;
  const { plan, classes, summary, slot, makeups } = data;
  const half = plan?.beforeMids || 7;
  return (
    <div className="cplan">
      <TermPlanStrip plan={plan} />
      {!slot ? <p className="tdash-muted text-sm">The {summary.total} class dates appear here once this course has a published time on the timetable.</p> : (
        <>
          <p className="text-sm mb-2">Every <strong>{slot.dayName}</strong>, {slot.time}{slot.room ? `, room ${slot.room}` : ''}{slot.published ? '' : ' (draft, not published yet)'}</p>
          <ClassProgress summary={summary} />
          <div className="cplan-halves">
            <Half title="Before the midterm exams" classes={classes.slice(0, half)} action={action} />
            {classes.length > half && <Half title="Before the final exams" classes={classes.slice(half)} action={action} />}
          </div>
          {makeups.some((m) => !m.forClass) && (
            <p className="text-xs tdash-muted">Extra classes: {makeups.filter((m) => !m.forClass).map((m) => `${fmtDate(m.date)} ${m.time} (${m.status})`).join(' · ')}</p>
          )}
        </>
      )}
    </div>
  );
}
