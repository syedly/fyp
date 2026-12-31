import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ClipboardCheck, Clock, Combine, FileText, Users, Video } from 'lucide-react';
import { setOnlineClass, dateTime } from '../../lib/dashboardStore';
import { CalendarList } from './DashWidgets';
import ClassProgress from '../timetable/ClassProgress';
import CancelledList from '../makeup/CancelledList';

/** One offering row with an inline editor for its online class link (teacher's own offerings only). */
function OfferingRow({ o, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(o.onlineClassUrl);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const r = await setOnlineClass(o._id, url.trim());
      onSaved(o._id, r.onlineClassUrl);
      setEditing(false);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="tdash-course-row flex-wrap">
      <div className="min-w-0">
        <h3 className="tdash-course-title">{o.course}</h3>
        <p className="tdash-muted text-sm">
          {o.sections.length ? `Section ${o.sections.join(', ')}` : 'No section'} · {o.students} student{o.students === 1 ? '' : 's'}
          {o.semester && ` · ${o.semester}`}{o.status === 'Planned' && ' · planned'}
        </p>
        <ClassProgress summary={o.progress} />
        {o.onlineClassUrl && !editing && (
          <a href={o.onlineClassUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-700 hover:underline break-all">{o.onlineClassUrl}</a>
        )}
      </div>
      <div className="tdash-course-actions">
        {o.courseId && <Link to={`/courses/${o.courseId}`} className="tdash-pill teal">Open</Link>}
        {o.courseId && <Link to={`/courses/${o.courseId}/attendance`} className="tdash-pill green">Attendance</Link>}
        <button type="button" className="tdash-pill navy inline-flex items-center gap-1" onClick={() => setEditing((v) => !v)}>
          <Video className="w-3.5 h-3.5" /> {o.onlineClassUrl ? 'Online link' : 'Add online link'}
        </button>
      </div>
      {editing && (
        <form onSubmit={save} className="w-full flex flex-wrap gap-2 mt-2">
          <input
            type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2000}
            placeholder="https://meet.google.com/… (leave empty to remove)" aria-label="Online class link"
            className="flex-1 min-w-[220px] border border-gray-200 rounded-md px-3 py-1.5 text-sm"
          />
          <button type="submit" className="tdash-btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" className="tdash-btn-ghost" onClick={() => { setEditing(false); setUrl(o.onlineClassUrl); setErr(''); }}>Cancel</button>
          {err && <p className="w-full text-sm text-red-700" role="alert">{err}</p>}
        </form>
      )}
    </article>
  );
}

/** One card for a merged (combined) class: its member offerings are listed inside, not as separate rows. */
function CombinedRow({ c, progress }) {
  return (
    <article className="tdash-course-row flex-wrap">
      <div className="min-w-0">
        <span className="mrg-badge"><Combine className="w-3 h-3" aria-hidden="true" /> Combined · {c.code}</span>
        <h3 className="tdash-course-title mt-1">{c.title || c.course}</h3>
        <p className="tdash-muted text-sm">
          <Users className="w-3.5 h-3.5 inline" aria-hidden="true" /> {c.students} student{c.students === 1 ? '' : 's'}
          {c.semester && ` · ${c.semester}`}{c.teachers.length > 1 && ` · with ${c.teachers.join(', ')}`}
        </p>
        <ul className="mrg-groups mt-1">
          {c.groups.map((g) => <li key={g.offeringId}>{[g.program, g.sections.join(', ')].filter(Boolean).join(' ') || 'Group'} · {g.students}</li>)}
        </ul>
        <ClassProgress summary={progress} />
      </div>
      <div className="tdash-course-actions">
        <Link to={`/teacher/merged-classes/${c._id}`} className="tdash-pill teal">Open class</Link>
        {c.courseId && c.owner && <Link to={`/courses/${c.courseId}`} className="tdash-pill navy">Course work</Link>}
      </div>
    </article>
  );
}

export default function TeacherUmsPanel({ dash, onChange }) {
  if (!dash) return null;
  const combined = dash.combined || [];
  const single = dash.offerings.filter((o) => !o.combined);
  const count = single.length + combined.length;
  const saved = (id, url) => onChange({ ...dash, offerings: dash.offerings.map((o) => (o._id === id ? { ...o, onlineClassUrl: url } : o)) });

  return (
    <>
      <div className="tdash-mid">
        <section className="tdash-card tdash-span-2" aria-label="My classes">
          <div className="tdash-card-head">
            <h2>My classes this semester</h2>
            <span className="tdash-muted text-sm">{count} class{count === 1 ? '' : 'es'}</span>
          </div>
          {count === 0 ? (
            <p className="tdash-muted text-sm">No course offerings are allocated to you yet.</p>
          ) : (
            <div className="tdash-course-list">
              {combined.map((c) => <CombinedRow key={c._id} c={c} progress={dash.offerings.find((o) => c.groups.some((g) => String(g.offeringId) === String(o._id) || g.offeringId === o.offeringId))?.progress} />)}
              {single.map((o) => <OfferingRow key={o._id} o={o} onSaved={saved} />)}
            </div>
          )}
        </section>

        <section className="tdash-card" aria-label="Today">
          <div className="tdash-card-head">
            <h2>Today&apos;s classes</h2>
            <Clock className="w-4 h-4 text-[#0d8f84]" />
          </div>
          {dash.today.length === 0 ? (
            <p className="tdash-muted text-sm">No classes on your timetable today. <Link to="/teacher/timetable" className="text-blue-700 hover:underline">Timetable</Link></p>
          ) : (
            <ul className="space-y-2 text-sm">
              {dash.today.map((s) => (
                <li key={s._id} className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{s.course || s.title}</span>
                  <span className="tdash-muted shrink-0">{s.time} · {s.room}</span>
                </li>
              ))}
            </ul>
          )}
          {dash.cancelledClasses?.length > 0 && (
            <>
              <h3 className="font-bold text-sm mt-4 mb-2">Cancelled classes <Link to="/teacher/makeup" className="text-[#0d8f84] font-semibold">Open →</Link></h3>
              <CancelledList items={dash.cancelledClasses.slice(0, 5)} />
            </>
          )}
        </section>
      </div>

      <div className="tdash-mid">
        <section className="tdash-card" aria-label="Pending grading">
          <div className="tdash-card-head">
            <h2>Pending grading</h2>
            <ClipboardCheck className="w-4 h-4 text-[#0d8f84]" />
          </div>
          {dash.grading.length === 0 ? <p className="tdash-muted text-sm">No submissions waiting.</p> : (
            <ul className="space-y-2 text-sm">
              {dash.grading.map((g) => (
                <li key={g.assignmentId} className="flex justify-between gap-2">
                  <Link to={`/courses/${g.courseId}?tab=assignments`} className="min-w-0 truncate text-blue-700 hover:underline" title={`${g.title} · ${g.course}`}>{g.title} <span className="tdash-muted">· {g.course}</span></Link>
                  <span className="font-semibold shrink-0">{g.pending}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tdash-card" aria-label="Exams">
          <div className="tdash-card-head">
            <h2>Exams</h2>
            <Link to="/teacher/exams" className="text-sm text-blue-700 hover:underline">Open</Link>
          </div>
          {dash.marksToEnter.length > 0 && (
            <div className="mb-3">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-700 flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Marks to enter</p>
              <ul className="space-y-1 text-sm mt-1">
                {dash.marksToEnter.map((e) => <li key={e._id}>{e.course} · {e.title}</li>)}
              </ul>
            </div>
          )}
          {dash.exams.length === 0 ? <p className="tdash-muted text-sm">No upcoming exams.</p> : (
            <ul className="space-y-2 text-sm">
              {dash.exams.map((e) => (
                <li key={e._id}>
                  <p className="font-semibold">{e.course} · {e.title}</p>
                  <p className="tdash-muted text-xs">{dateTime(e.startsAt)}{e.room && ` · ${e.room}`}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tdash-card" aria-label="Academic calendar">
          <div className="tdash-card-head">
            <h2>Academic calendar</h2>
            <CalendarDays className="w-4 h-4 text-[#0d8f84]" />
          </div>
          <CalendarList events={dash.calendar} />
        </section>
      </div>
    </>
  );
}
