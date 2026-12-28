import { CalendarClock } from 'lucide-react';
import { shortDate } from '../../lib/dashboardStore';
import '../../timetable-sheet.css';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A student's own timetable in the layout of the office's printed sheet (pages/admin/TimetableSheet): the same header,
 * degree band and columns, with only the student's own courses. block: one term of GET /timetable/my/sheet.
 */
export default function StudentSheet({ university, student, block }) {
  const { term, program, semester: sem, summary } = block;
  const now = new Date();
  const running = now >= new Date(term.startDate) && now <= new Date(new Date(term.endDate).getTime() + 86400000);
  const today = running ? now.getDay() : null;
  const shifts = [...new Set(sem.sections.map((s) => s.shift))];

  return (
    <div className="tts-sheet tts-student">
      <header className="tts-head">
        <img src="/feham-logo.png" alt="" className="tts-logo" />
        <div>
          <h2>{university.toUpperCase()}</h2>
          <p>TIME TABLE — {(shifts.join(' & ') || 'Regular').toUpperCase()}</p>
        </div>
      </header>
      <div className="tts-band">{[program.code, program.name].filter(Boolean).join(' · ')} — {term.name}</div>

      <section className="tts-semblock" aria-label={`Semester ${sem.roman}`}>
        <div className="tts-semhead">
          <span className="tts-roman">{sem.roman}</span>
          <div className="tts-semtitle">
            <strong>{student.name}{student.rollNumber && <span className="tts-roll"> · {student.rollNumber}</span>}</strong>
            <small>Semester {sem.roman} · {plural(summary.courses, 'course')} · {summary.creditHours} credit hours · {shortDate(term.startDate)} to {shortDate(term.endDate)}</small>
          </div>
          <div className="tts-secs">
            {sem.sections.map((s) => (
              <div key={s._id} className="tts-sec is-plain"><span className="tts-sec-name">{s.name}</span><span className="tts-sec-meta">{plural(s.students, 'student')} · {s.shift}</span></div>
            ))}
          </div>
        </div>
        <div className="tts-scroll">
          <table className="tts-table">
            <thead>
              <tr className="tts-colhead">
                <th className="w-sr">Sr#</th><th>Class Title</th><th className="w-course">Course Title</th><th>Merger</th><th>Instructor</th>
                <th>Room</th><th>Semester</th><th>Strength</th>
                {sem.days.map((d) => <th key={d.day} className={`w-day ${d.day === today ? 'is-today' : ''}`}>{d.name}{d.day === today && <span className="sr-only"> (today)</span>}</th>)}
              </tr>
            </thead>
            <tbody>
              {sem.rows.map((r) => {
                const s = r.schedule;
                return (
                  <tr key={r.offeringId} className={`tts-row is-${r.status}`}>
                    <td className="w-sr">{r.sr}</td>
                    <td className="nowrap" data-label="Class">{r.classTitle}<span className="tts-sub">{r.section}</span></td>
                    <td className="w-course" data-label="Course">{r.course.title}<span className="tts-sub">{r.course.code}{r.course.creditHours != null ? ` · ${r.course.creditHours} cr` : ''}{!s && <span className="tts-chip is-none">Class time not published yet</span>}</span></td>
                    <td data-label="Merger" className={r.merged ? '' : 'is-blank'}>{r.merged ? <span title={`${r.merged.total} students together`}>{r.merged.partners.join(', ') || '—'}<span className="tts-sub"><span className="mrg-badge">{r.merged.code}</span></span></span> : ''}</td>
                    <td data-label="Instructor">{r.teacher ? r.teacher.name : <span className="tts-warn">Not assigned yet</span>}</td>
                    <td className={`nowrap ${s?.room ? '' : 'is-blank'}`} data-label="Room">{s?.room ? <><b className="tts-room">{s.room.roomNumber}</b>{s.room.building && <span className="tts-sub">{s.room.building}</span>}</> : ''}</td>
                    <td className="center" data-label="Semester">{sem.roman}</td>
                    <td className="center" data-label="Strength">{r.strength}</td>
                    {sem.days.map((d) => (
                      <td key={d.day} data-label={d.name} className={`w-day ${s && s.day === d.day ? 'tts-slot is-pub' : ''}`}>{s && s.day === d.day ? <span className="tts-slot-txt">{s.time.split('-')[0]}-<wbr />{s.time.split('-')[1]}</span> : ''}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {summary.unscheduled > 0 && (
          <p className="tts-wait"><CalendarClock size={17} aria-hidden="true" /> {summary.scheduled === 0
            ? 'The timetable office has not published class times and rooms for your class yet. They appear here, and you get a notification, as soon as it does.'
            : `${plural(summary.unscheduled, 'course')} ${summary.unscheduled === 1 ? 'has' : 'have'} no published class time and room yet. You get a notification when the timetable office publishes ${summary.unscheduled === 1 ? 'it' : 'them'}.`}</p>
        )}
      </section>
    </div>
  );
}
