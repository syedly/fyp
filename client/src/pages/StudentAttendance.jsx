/**
 * Student: their own attendance (spec v2 Phase 10) — overall, by subject, by month and day by day, in the four
 * categories Present / Late / Absent / Approved Leave, with the approved leave that produced each leave entry.
 * The server returns only the signed-in student's records.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Clock, Inbox } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { MakeupBadge, StatusTag } from '../components/timetable/WeekGrid';
import { friendlyError } from '../lib/api';
import * as att from '../lib/attendanceStore';
import * as tt from '../lib/timetableStore';

const LINKS = [
  { to: '/student/attendance', label: 'Attendance', icon: <CalendarCheck className="w-4 h-4" /> },
  { to: '/student/timetable', label: 'Timetable', icon: <Clock className="w-4 h-4" /> },
  { to: '/student/applications', label: 'Leave & applications', icon: <Inbox className="w-4 h-4" /> },
];
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

function Meter({ percent, threshold }) {
  const v = percent ?? 0;
  return (
    <div className="att-meter" role="img" aria-label={percent === null ? 'No classes yet' : `${percent}%`}>
      <span className={`att-meter-fill ${percent !== null && percent < threshold ? 'is-short' : ''}`} style={{ width: `${Math.min(100, v)}%` }} />
      <span className="att-meter-line" style={{ left: `${threshold}%` }} title={`Required ${threshold}%`} />
    </div>
  );
}

export function StudentAttendancePage() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [semesterId, setSemesterId] = useState('');
  const [tab, setTab] = useState('subjects');
  const [filter, setFilter] = useState('');
  const latest = att.useLatest();
  const load = useCallback(() => { setErr(''); latest(att.myAttendance(semesterId)).then(setData).catch((e) => setErr(friendlyError(e))); }, [semesterId, latest]);
  useEffect(() => { load(); }, [load]);
  const log = useMemo(() => (data?.log || []).filter((l) => !filter || l.status === filter), [data, filter]);
  const p = data?.policy;

  return (
    <AppShell kicker="Student" title="My Attendance" subtitle="Every class you were marked in, with approved leave shown separately." links={LINKS}>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <>
          <div className="att-hero feham-card p-4 mb-3">
            <div>
              <p className="text-xs text-gray-500">Overall attendance</p>
              <p className={`att-big ${data.overall.short ? 'text-red-700' : ''}`}>{att.pct(data.overall.percent)}</p>
              <Meter percent={data.overall.percent} threshold={p.threshold} />
              <p className="text-xs text-gray-500 mt-1">{att.policyText(p)}</p>
            </div>
            <div className="att-counts">
              {[['Present', data.overall.present], ['Late', data.overall.late], ['Absent', data.overall.absent], ['Approved Leave', data.overall.leave]].map(([k, v]) => (
                <span key={k} className={`att-count ${att.STATUS_STYLE[k]}`}><strong>{v}</strong> {k}</span>
              ))}
            </div>
            {data.semesters.length > 1 && (
              <label className="text-xs font-semibold">Semester
                <select className="feham-field" value={semesterId} onChange={(e) => setSemesterId(e.target.value)}>
                  <option value="">All semesters</option>
                  {data.semesters.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </label>
            )}
          </div>
          {data.subjects.some((s) => s.short) && (
            <p className="feham-alert feham-alert-error mb-3" role="alert">
              Short attendance in {data.subjects.filter((s) => s.short).map((s) => s.code || s.title).join(', ')}: below the required {p.threshold}%.
            </p>
          )}
          <div className="feham-tabs mb-3" role="tablist">
            {[['subjects', 'By subject'], ['months', 'By month'], ['log', 'Day by day'], ['leave', `Approved leave (${data.leaves.length})`]].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === 'subjects' && (data.subjects.length === 0 ? <EmptyState title="No courses">Your enrolled courses appear here.</EmptyState> : (
            <div className="att-subjects">
              {data.subjects.map((s) => (
                <div key={s._id} className={`feham-card p-3 ${s.short ? 'att-short-card' : ''}`}>
                  <div className="flex justify-between gap-2">
                    <div><p className="font-semibold text-sm">{s.code} {s.title}</p><p className="text-xs text-gray-500">{s.teacher?.name || 'Teacher not allocated'} · {s.semester}</p></div>
                    <p className={`text-lg font-bold ${s.short ? 'text-red-700' : ''}`}>{att.pct(s.percent)}</p>
                  </div>
                  <Meter percent={s.percent} threshold={p.threshold} />
                  <p className="text-xs text-gray-600 mt-1">{s.held} classes · {s.present} present · {s.late} late · {s.absent} absent · {s.leave} leave</p>
                </div>
              ))}
            </div>
          ))}

          {tab === 'months' && (data.months.length === 0 ? <EmptyState title="No attendance yet">Months appear once your teachers take attendance.</EmptyState> : (
            <div className="feham-card p-3 overflow-x-auto">
              <table className="att-table">
                <thead><tr><th>Month</th><th>Classes</th><th>Present</th><th>Late</th><th>Absent</th><th>Leave</th><th>%</th></tr></thead>
                <tbody>{data.months.map((m) => (
                  <tr key={m.month} className={m.short ? 'is-short' : ''}><td>{monthName(m.month)}</td><td>{m.held}</td><td>{m.present}</td><td>{m.late}</td><td>{m.absent}</td><td>{m.leave}</td><td className="font-semibold">{att.pct(m.percent)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ))}

          {tab === 'log' && (
            <div className="feham-card p-3 overflow-x-auto">
              <select className="feham-field max-w-[12rem] mb-2" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Status">
                <option value="">All statuses</option>{['Present', 'Late', 'Absent', 'Approved Leave'].map((s) => <option key={s}>{s}</option>)}
              </select>
              {log.length === 0 ? <p className="text-sm text-gray-500">Nothing to show.</p> : (
                <table className="att-table">
                  <thead><tr><th>Date</th><th>Course</th><th>Status</th></tr></thead>
                  <tbody>{log.map((l, i) => (
                    <tr key={i}>
                      <td className="whitespace-nowrap">{tt.fmtDate(l.date)}</td>
                      <td>{l.course} {l.kind === 'makeup' && <MakeupBadge />}</td>
                      <td><StatusTag status={l.status} />{l.leave && <span className="block text-xs text-gray-500">{l.leave.type}: {l.leave.reason}</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'leave' && (
            <div className="feham-card p-3">
              <p className="text-sm mb-2">Approved leave marks every class in its dates as <strong>Approved Leave</strong> automatically. <Link className="text-[#0d8f84] font-semibold" to="/student/applications">Apply for leave</Link></p>
              {data.leaves.length === 0 ? <p className="text-sm text-gray-500">No approved leave.</p> : (
                <ul className="space-y-2">{data.leaves.map((l) => (
                  <li key={l._id} className="border rounded-lg p-2 text-sm">
                    <p className="font-semibold">{l.type}: {l.reason} <span className="text-xs text-gray-500">{l.applicationNo}</span></p>
                    <p className="text-xs text-gray-600">{l.from === l.to ? tt.fmtDate(l.from) : `${tt.fmtDate(l.from)} – ${tt.fmtDate(l.to)}`}{l.impact ? ` · ${l.impact.classes} class(es) and ${l.impact.makeups} makeup class(es) marked` : ''}</p>
                  </li>
                ))}</ul>
              )}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
