/**
 * Teacher: the official attendance register of their classes (spec v2 Phase 10).
 * Pick a date → the classes taught that day (regular + MAKEUP) → mark Present / Late / Absent and submit.
 * Approved Leave arrives on its own from approved leave applications and is locked. Course summary shows each
 * student's percentage under the university policy. The live code check-in is still available.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { QrCode } from 'lucide-react';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { MakeupBadge } from '../components/timetable/WeekGrid';
import RegisterSheet from '../components/attendance/RegisterSheet';
import { friendlyError } from '../lib/api';
import * as att from '../lib/attendanceStore';
import * as tt from '../lib/timetableStore';
import { SessionWork } from './TeacherAcademics';
import ExportButtons from '../components/ExportButtons';
import UserAvatar from '../components/UserAvatar';

function Head({ title, lead, actions }) {
  return (
    <div className="tdash-page-head">
      <div><h1 className="tdash-page-title">{title}</h1>{lead && <p className="tdash-lead">{lead}</p>}</div>
      {actions && <div className="tdash-page-actions">{actions}</div>}
    </div>
  );
}

const registerLabel = (r) => (r ? (r.status === 'Submitted' ? 'Submitted' : 'Draft') : 'Not taken');

function RegisterTab({ onOfferings }) {
  const [date, setDate] = useState(tt.isoToday());
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [session, setSession] = useState(null);
  const pending = useRef(null);
  const latest = att.useLatest();
  const load = useCallback(() => {
    setErr('');
    return latest(att.myClasses(date)).then((d) => { setData(d); onOfferings?.(d.offerings); }).catch((e) => setErr(friendlyError(e)));
  }, [date, onOfferings, latest]);
  useEffect(() => { setOpen(pending.current); pending.current = null; load(); }, [load]);

  return (
    <>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <label className="text-xs font-semibold">Date
          <input type="date" className="feham-field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button type="button" className="tdash-btn-ghost" onClick={() => setDate(tt.isoToday())}>Today</button>
        {data && <span className="tdash-muted text-sm self-center">{data.day}</span>}
      </div>
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <div className="att-layout">
          <div>
            <div className="tdash-card mb-3">
              <h2 className="font-semibold mb-2">Classes on {tt.fmtDate(data.date)}</h2>
              {data.classes.length === 0 ? <p className="tdash-muted text-sm">No classes on this day.</p> : (
                <ul className="att-class-list">
                  {data.classes.map((c) => {
                    const key = c.kind === 'makeup' ? c.sessionId : `${c.offering._id}|${c.date}`;
                    return (
                      <li key={key}>
                        <button type="button" className={`att-class ${open === key ? 'is-open' : ''}`} onClick={() => (c.kind === 'makeup' ? setSession(c.sessionId) : setOpen(key))}>
                          <span className="att-class-time">{c.time}</span>
                          <span className="att-class-main">
                            <strong>{c.offering.label}</strong>
                            <span className="tdash-muted text-xs">{c.classNo ? `Class ${c.classNo.week} of ${c.classNo.totalWeeks} · ` : ''}{c.offering.sections.join(' + ')} · room {c.room} · {c.enrolled} students</span>
                          </span>
                          <span className="att-class-state">
                            {c.kind === 'makeup' && <MakeupBadge />}
                            <span className={`tt-tag ${c.register?.status === 'Submitted' ? 'tt-green' : c.register ? 'tt-amber' : 'tt-gray'}`}>{registerLabel(c.register)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {data.missing.length > 0 && (
              <div className="tdash-card">
                <h2 className="font-semibold mb-1">Registers still to submit</h2>
                <p className="tdash-muted text-xs mb-2">Classes in the last two weeks without a submitted register.</p>
                <ul className="space-y-1">
                  {data.missing.map((m) => (
                    <li key={`${m.offering._id}|${m.date}`}>
                      <button type="button" className="att-missing" onClick={() => { const k = `${m.offering._id}|${m.date}`; if (m.date === date) setOpen(k); else { pending.current = k; setDate(m.date); } }}>
                        <span>{tt.fmtDate(m.date)} · {m.time}</span><span className="font-medium">{m.offering.label}</span>{m.draft && <span className="tt-tag tt-amber">Draft</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="tdash-card">
            {open ? <RegisterSheet key={open} offeringId={open.split('|')[0]} date={open.split('|')[1]} onSaved={load} />
              : <EmptyState title="Choose a class">Pick one of the day's classes to open its register. {att.policyText(data.policy)}</EmptyState>}
          </div>
        </div>
      )}
      {session && <SessionWork id={session} onClose={() => setSession(null)} onChanged={load} />}
    </>
  );
}

function SummaryTab({ offerings }) {
  const [id, setId] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const latest = att.useLatest();
  useEffect(() => { if (!id && offerings?.length) setId(offerings[0]._id); }, [offerings, id]);
  useEffect(() => {
    if (!id) return;
    setData(null); setErr('');
    latest(att.offeringSummary(id)).then(setData).catch((e) => setErr(friendlyError(e)));
  }, [id, latest]);
  if (!offerings) return <LoadingState />;
  if (!offerings.length) return <EmptyState title="No courses allocated">Courses allocated to you by the coordination office appear here.</EmptyState>;
  return (
    <>
      <div className="flex flex-wrap gap-2 items-end mb-3">
        <label className="text-xs font-semibold">Course
          <select className="feham-field" value={id} onChange={(e) => setId(e.target.value)}>
            {offerings.map((o) => <option key={o._id} value={o._id}>{o.label} · {o.sections.join(' + ')}</option>)}
          </select>
        </label>
        {id && <ExportButtons onExport={(type) => att.offeringCsv(id, type).catch((e) => setErr(friendlyError(e)))} />}
      </div>
      <ErrorState message={err} />
      {!data ? !err && <LoadingState /> : (
        <div className="att-layout att-layout-wide">
          <div className="tdash-card overflow-x-auto">
            <h2 className="font-semibold mb-1">Students ({data.students.length}) {data.shortCount > 0 && <span className="tt-tag tt-red ml-1">{data.shortCount} short</span>}</h2>
            <p className="tdash-muted text-xs mb-2">{att.policyText(data.policy)}</p>
            <table className="att-table">
              <thead><tr><th>Student</th><th>Held</th><th>Present</th><th>Late</th><th>Absent</th><th>Leave</th><th>%</th></tr></thead>
              <tbody>{data.students.map((s) => (
                <tr key={s._id} className={s.short ? 'is-short' : ''}>
                  <td><span className="with-av"><UserAvatar id={s._id} name={s.name} /><span><span className="font-medium">{s.name}</span><span className="block text-xs tdash-muted">{s.registrationNo}</span></span></span></td>
                  <td>{s.held}</td><td>{s.present}</td><td>{s.late}</td><td>{s.absent}</td><td>{s.leave}</td><td className="font-semibold">{att.pct(s.percent)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="tdash-card">
            <h2 className="font-semibold mb-2">Classes</h2>
            {data.history.length === 0 ? <p className="tdash-muted text-sm">No attendance taken yet.</p> : (
              <ul className="space-y-1 text-sm">{data.history.map((h, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 border-b pb-1">
                  <span>{tt.fmtDate(h.date)} {h.time && <span className="tdash-muted text-xs">{h.time}</span>} {h.kind === 'makeup' && <MakeupBadge />}{h.kind === 'checkin' && <span className="tt-tag tt-gray">Code check-in</span>}</span>
                  <span className="text-xs">{h.status !== 'Code check-in' && <span className={`tt-tag ${h.status === 'Submitted' ? 'tt-green' : h.status === 'Draft' ? 'tt-amber' : 'tt-gray'}`}>{h.status}</span>} {Object.entries(h.counts).map(([k, v]) => `${k[0]}${k === 'Approved Leave' ? 'L' : ''} ${v}`).join(' · ')}</span>
                </li>
              ))}</ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function TeacherAttendancePage() {
  const { courses } = useTeacherCourses();
  const [tab, setTab] = useState('register');
  const [offerings, setOfferings] = useState(null);
  return (
    <TeacherDashLayout courses={courses}>
      <Head title="Attendance" lead="The official register of your classes. Students on approved leave are marked automatically and locked."
        actions={<Link to="/teacher/attendance/checkin" className="tdash-btn-ghost"><QrCode className="w-4 h-4" /> Live code check-in</Link>} />
      <div className="feham-tabs mb-3" role="tablist">
        {[['register', 'Class register'], ['summary', 'Course summary']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div hidden={tab !== 'register'}><RegisterTab onOfferings={setOfferings} /></div>
      {tab === 'summary' && <SummaryTab offerings={offerings} />}
    </TeacherDashLayout>
  );
}
