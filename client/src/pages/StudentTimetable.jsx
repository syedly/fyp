/**
 * Student: official timetable (the office's printed sheet with only their own courses, a week view, MAKEUP classes),
 * print / PDF / calendar link, upcoming classes, makeup attendance and the syllabus
 * coverage of their courses (spec v2 Phase 9). The server returns only the student's own enrolled offerings.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { BookOpenCheck, CalendarPlus, Clock, FileDown, Loader2, Printer } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import StudentSheet from '../components/timetable/StudentSheet';
import CalendarLinks from '../components/timetable/CalendarLinks';
import { courseLook, savePreferences, usePreferences } from '../lib/preferencesStore';
import WeekGrid, { MakeupBadge, StatusTag, ProgressBar } from '../components/timetable/WeekGrid';
import { friendlyError } from '../lib/api';
import * as tt from '../lib/timetableStore';
import { CoursePlans, WeekBanner, UpcomingList, SyllabusDetail } from './TeacherAcademics';
import CancelledList, { cancelledOfTimetable } from '../components/makeup/CancelledList';

const SAVED_VIEWS = ['sheet', 'week', 'upcoming']; // the last one chosen opens first next time

const LINKS = [
  { to: '/student/timetable', label: 'Timetable', icon: <Clock className="w-4 h-4" /> },
  { to: '/student/syllabus', label: 'Syllabus', icon: <BookOpenCheck className="w-4 h-4" /> },
];

export function StudentTimetablePage() {
  const { preferences } = usePreferences();
  const [data, setData] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [err, setErr] = useState('');
  const [params] = useSearchParams();
  const [picked, setPicked] = useState(['cancelled', 'plan', 'makeup'].includes(params.get('view')) ? params.get('view') : '');
  const [busy, setBusy] = useState('');
  const [calendar, setCalendar] = useState(false);
  const tab = picked || preferences.timetableView;
  // The view chosen last opens first next time (also on another device).
  const setTab = (k) => { setPicked(k); if (SAVED_VIEWS.includes(k) && k !== preferences.timetableView) savePreferences({ timetableView: k }).catch(() => {}); };
  const load = useCallback(() => {
    setErr('');
    Promise.all([tt.myTimetable(), tt.mySheet()]).then(([d, s]) => { setSheet(s); setData(d); }).catch((e) => setErr(friendlyError(e)));
  }, []);
  async function run(kind, fn) {
    setBusy(kind);
    setErr('');
    try { await fn(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(''); }
  }
  useEffect(() => { load(); }, [load]);
  // The browser's print window for the sheet itself (see .print-area): a PDF would be downloaded by many browsers instead.
  function print() {
    const title = document.title;
    document.title = `Feham timetable ${sheet.student.rollNumber || ''}`.trim(); // the name offered by "Save as PDF"
    window.print();
    document.title = title;
  }

  const week = useMemo(() => {
    if (!data) return [];
    const today = new Date(`${tt.isoToday()}T00:00:00Z`);
    const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    const sunday = new Date(today.getTime() + (6 - ((today.getUTCDay() + 6) % 7)) * 86400000).toISOString().slice(0, 10);
    return [...data.regular, ...data.makeup.filter((m) => m.date >= monday && m.date <= sunday && m.status !== 'Cancelled')]
      .map((x) => { const look = courseLook(preferences, x.offeringId, x.course.title); return { ...x, course: { ...x.course, title: look.name }, color: look.color }; });
  }, [data, preferences]);
  const days = useMemo(() => {
    const set = new Set([1, 2, 3, 4, 5, 6]);
    week.forEach((x) => set.add(x.day));
    return [1, 2, 3, 4, 5, 6, 0].filter((d) => set.has(d));
  }, [week]);
  const makeupStats = useMemo(() => {
    const held = (data?.makeup || []).filter((m) => m.attendanceTaken && m.myAttendance !== 'Approved Leave');
    const present = held.filter((m) => ['Present', 'Late'].includes(m.myAttendance)).length;
    return { held: held.length, present, percent: held.length ? Math.round((present / held.length) * 100) : null };
  }, [data]);

  return (
    <AppShell kicker="Student" title="My Timetable" subtitle="Your regular classes and any makeup classes, with rooms and teachers." links={LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <WeekBanner semesters={data.semesters} />
          <div className="stt-bar">
          <div className="feham-tabs" role="tablist" aria-label="Timetable view">
            {[['sheet', 'Timetable'], ['week', 'This week'], ['upcoming', 'Next 7 days'], ['plan', '14 classes'], ['cancelled', `Cancelled (${data.cancelled.length})`], ['makeup', `Makeup classes (${data.makeup.length})`]].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div className="stt-actions">
            <button type="button" className="tdash-btn-ghost" disabled={!!busy || !sheet.terms.length} onClick={print}><Printer className="w-4 h-4" /> Print</button>
            <button type="button" className="tdash-btn-ghost" disabled={!!busy || !data.regular.length} title="Google Calendar, Outlook or your phone" onClick={() => setCalendar(true)}><CalendarPlus className="w-4 h-4" /> Add to calendar</button>
            <button type="button" className="tdash-btn-primary" disabled={!!busy || !sheet.terms.length} onClick={() => run('pdf', () => tt.downloadMySheet(sheet.terms[0].term._id))}>{busy === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />} Download PDF</button>
          </div>
          </div>
          {calendar && <CalendarLinks onClose={() => setCalendar(false)} />}
          {sheet.terms.length > 0 && createPortal(<div className="print-area" aria-hidden="true"><StudentSheet university={sheet.university} student={sheet.student} block={sheet.terms[0]} /></div>, document.body)}
          {tab === 'sheet' && (sheet.terms.length ? sheet.terms.map((b, i) => (
            <div key={b.term._id} className={i ? 'mt-4' : ''}>
              <StudentSheet university={sheet.university} student={sheet.student} block={b} />
              {i > 0 && <div className="stt-actions mt-2"><button type="button" className="tdash-btn-ghost" disabled={!!busy} onClick={() => run('pdf', () => tt.downloadMySheet(b.term._id))}><FileDown className="w-4 h-4" /> {b.term.name} as PDF</button></div>}
            </div>
          )) : <EmptyState title="No courses this term">Your timetable appears here once the office enrols you in the courses of your class.</EmptyState>)}
          {tab === 'week' && (week.length ? <div className="feham-card p-3"><WeekGrid items={week} days={days} highlightDay={new Date().getDay()} /></div>
            : <EmptyState title="No timetable yet">Your classes appear here once the timetable office schedules your courses.</EmptyState>)}
          {tab === 'upcoming' && <div className="feham-card p-4"><UpcomingList items={data.upcoming} /></div>}
          {tab === 'plan' && <MyPlans />}
          {tab === 'cancelled' && <div className="feham-card p-4"><CancelledList items={cancelledOfTimetable(data)} empty="None of your classes was cancelled in the last two weeks or the days to come." /></div>}
          {tab === 'makeup' && (
            <div className="feham-card p-4 overflow-x-auto">
              <p className="text-sm mb-2">Makeup attendance: {makeupStats.percent === null ? 'no classes held yet' : `${makeupStats.present} of ${makeupStats.held} attended (${makeupStats.percent}%) — counted in your course attendance`}</p>
              {data.makeup.length === 0 ? <p className="text-sm text-gray-500">No makeup classes.</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Date</th><th>Time</th><th>Course</th><th>Room</th><th>Status</th><th>My attendance</th></tr></thead>
                  <tbody>{data.makeup.map((m) => (
                    <tr key={m._id} className="border-b">
                      <td className="py-2 whitespace-nowrap">{tt.fmtDate(m.date)}</td><td className="whitespace-nowrap">{m.time}</td>
                      <td>{m.course.code} {m.course.title} <MakeupBadge /><div className="text-xs text-gray-400">{m.teacher?.name}</div></td>
                      <td>{m.room?.roomNumber}</td><td><StatusTag status={m.status} /></td>
                      <td>{m.myAttendance ? <StatusTag status={m.myAttendance} /> : <span className="text-xs text-gray-400">{m.attendanceTaken ? 'not marked' : '—'}</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}

/** The 14 dated classes of each of the student's courses. */
function MyPlans() {
  const [state, setState] = useState({});
  useEffect(() => { tt.progress().then((d) => setState({ items: d.items.map((p) => ({ offeringId: p.offeringId, course: p.course, sections: [] })) })).catch((e) => setState({ err: friendlyError(e) })); }, []);
  if (state.err) return <ErrorState message={state.err} />;
  return state.items ? <CoursePlans items={state.items} /> : <LoadingState />;
}

export function StudentSyllabusPage() {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { tt.mySyllabus().then((d) => { setList(d.items || []); setOpen(d.items?.[0]?.offeringId || ''); }).catch((e) => setErr(friendlyError(e))); }, []);
  return (
    <AppShell kicker="Student" title="Course Syllabus" subtitle="What each course covers and which topics your teacher has completed." links={LINKS}>
      <ErrorState message={err} />
      {!list ? !err && <LoadingState /> : list.length === 0 ? <EmptyState title="No current courses">Your enrolled courses appear here.</EmptyState> : (
        <>
          <div className="feham-card p-4 mb-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Course</th><th>Teacher</th><th>Covered</th><th /></tr></thead>
              <tbody>{list.map((o) => (
                <tr key={o.offeringId} className={`border-b ${open === o.offeringId ? 'bg-teal-50' : ''}`}>
                  <td className="py-2"><strong>{o.course.code}</strong> {o.course.title}</td><td>{o.teacher}</td><td><ProgressBar stats={o} /></td>
                  <td><button type="button" className="tdash-btn-ghost" onClick={() => setOpen(o.offeringId)}>Open</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {open && <SyllabusDetail key={open} offeringId={open} />}
        </>
      )}
    </AppShell>
  );
}
