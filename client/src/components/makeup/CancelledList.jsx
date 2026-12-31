import { CalendarX2 } from 'lucide-react';
import { StatusTag } from '../timetable/WeekGrid';
import { fmtDate } from '../../lib/timetableStore';

/** Cancelled classes of a student or teacher, with the reason and the makeup class once it is booked. */
export default function CancelledList({ items = [], nameOf = (c) => c.course, empty = 'No class was cancelled.' }) {
  if (!items.length) return <p className="tdash-muted text-sm">{empty}</p>;
  return (
    <ul className="cxl-list">
      {items.map((c) => (
        <li key={c._id}>
          <CalendarX2 className="w-4 h-4" aria-hidden="true" />
          <div className="min-w-0">
            <p><strong>{c.code} {nameOf(c)}</strong> · class {c.number}</p>
            <p className="tdash-muted text-xs">{fmtDate(c.date)}, {c.time} · {c.kind === 'Holiday' ? `Holiday: ${String(c.reason).replace(/^Holiday:\s*/, '')}` : c.reason}</p>
            {c.makeupClass && <p className="cxl-makeup">Makeup: {fmtDate(c.makeupClass.date)}, {c.makeupClass.time}{c.makeupClass.room ? `, room ${c.makeupClass.room}` : ''}</p>}
          </div>
          {c.makeup && <StatusTag status={c.makeup} />}
        </li>
      ))}
    </ul>
  );
}

/** A row of GET /makeup/missed in the shape above. */
export const cancelledRow = (r) => ({ ...r, code: r.course.code, course: r.course.title, makeup: r.status, makeupClass: r.makeup });

/** The `cancelled` list of GET /timetable/my in the shape above. */
export const cancelledOfTimetable = (data) => data.cancelled.map((c) => {
  const slot = data.regular.find((r) => r.offeringId === c.offeringId);
  const m = data.makeup.find((x) => x._id === c.makeupSessionId);
  return { ...c, code: slot?.course.code || '', course: slot?.course.title || '', time: slot?.time || '', makeup: c.status, makeupClass: m ? { date: m.date, time: m.time, room: m.room?.roomNumber } : null };
});
