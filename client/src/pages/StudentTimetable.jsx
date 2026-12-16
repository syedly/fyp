/**
 * Student: official timetable (regular + MAKEUP classes), upcoming classes, makeup attendance and the syllabus
 * coverage of their courses (spec v2 Phase 9). The server returns only the student's own enrolled offerings.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Clock } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import WeekGrid, { MakeupBadge, StatusTag, ProgressBar } from '../components/timetable/WeekGrid';
import { friendlyError } from '../lib/api';
import * as tt from '../lib/timetableStore';
import { WeekBanner, UpcomingList, SyllabusDetail } from './TeacherAcademics';

const LINKS = [
  { to: '/student/timetable', label: 'Timetable', icon: <Clock className="w-4 h-4" /> },
  { to: '/student/syllabus', label: 'Syllabus', icon: <BookOpenCheck className="w-4 h-4" /> },
];

export function StudentTimetablePage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('week');
  const load = useCallback(() => { setErr(''); tt.myTimetable().then(setData).catch((e) => setErr(friendlyError(e))); }, []);
  useEffect(() => { load(); }, [load]);

  const week = useMemo(() => {
    if (!data) return [];
    const today = new Date(`${tt.isoToday()}T00:00:00Z`);
    const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    const sunday = new Date(today.getTime() + (6 - ((today.getUTCDay() + 6) % 7)) * 86400000).toISOString().slice(0, 10);
    return [...data.regular, ...data.makeup.filter((m) => m.date >= monday && m.date <= sunday && m.status !== 'Cancelled')];
  }, [data]);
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
          <div className="feham-tabs mb-3" role="tablist">
            {[['week', 'This week'], ['upcoming', 'Next 7 days'], ['makeup', `Makeup classes (${data.makeup.length})`]].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          {tab === 'week' && (week.length ? <div className="feham-card p-3"><WeekGrid items={week} days={days} highlightDay={new Date().getDay()} /></div>
            : <EmptyState title="No timetable yet">Your classes appear here once the timetable office schedules your courses.</EmptyState>)}
          {tab === 'upcoming' && <div className="feham-card p-4"><UpcomingList items={data.upcoming} /></div>}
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
