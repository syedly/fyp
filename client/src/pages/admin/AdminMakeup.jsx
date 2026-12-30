/**
 * Admin / Department Coordinator: makeup class applications, scheduling, sessions and syllabus progress (spec v2 Phase 9).
 * Coordinators review their department's applications; holders of admin.makeup.approve decide; admin.makeup.schedule books
 * dated sessions after the server has checked teacher, section, student and room availability on every date.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, DataTable, Modal, Field, FormGrid, RowActions, ErrorState,
} from '../../components/admin/AcademicUI';
import { LoadingState } from '../../components/ui';
import { StatusTag, ProgressBar, MakeupBadge } from '../../components/timetable/WeekGrid';
import { useAuth } from '../../context/AuthContext';
import * as tt from '../../lib/timetableStore';
import { Conflicts } from './AdminTimetable';
import ExportButtons from '../../components/ExportButtons';

/** Slot definitions of both shifts, loaded once per dialog. */
function useShifts() {
  const [shifts, setShifts] = useState(null);
  useEffect(() => { tt.slots().then((d) => setShifts(d.shifts)).catch(() => {}); }, []);
  return shifts;
}

/** The whole slots of one date, or "Own time" with a start and an end chosen by the admin (the server checks the room). */
function SlotSelect({ shifts, shift, date, start, end, onChange }) {
  const list = tt.slotsOn(shifts, shift, date);
  const slot = list.find((s) => tt.toHHMM(s.start) === start && tt.toHHMM(s.end) === end);
  const [own, setOwn] = useState(false);
  const custom = own || (!!start && !!list.length && !slot);
  return (
    <>
    <select className="feham-field" value={custom ? 'OWN' : slot?.key || ''} aria-label="Time slot" required onChange={(e) => { const s = list.find((x) => x.key === e.target.value); setOwn(!s); if (s) onChange({ start: tt.toHHMM(s.start), end: tt.toHHMM(s.end) }); }}>
      <option value="" disabled>Choose a slot</option>
      {list.map((s) => <option key={s.key} value={s.key}>{s.time}</option>)}
      <option value="OWN">Own time…</option>
    </select>
    {custom && (
      <span className="flex gap-2 mt-1">
        <input type="time" className="feham-field" aria-label="Starts at" min="08:00" max="20:00" value={start} onChange={(e) => onChange({ start: e.target.value, end })} required />
        <input type="time" className="feham-field" aria-label="Ends at" min="09:00" max="21:00" value={end} onChange={(e) => onChange({ start, end: e.target.value })} required />
      </span>
    )}
    </>
  );
}

const TABS = [['requests', 'Applications'], ['sessions', 'Makeup sessions'], ['syllabus', 'Syllabus progress']];

export default function AdminMakeupPage() {
  const { toast, flash } = useFlash();
  const [tab, setTab] = useState('requests');
  return (
    <AcademicShell>
      <PageHead
        title="Makeup Classes"
        subtitle="Teachers apply when the syllabus cannot be finished in the regular classes. Review, approve, then book sessions on free dates. Makeup classes have no weekly limit and are shown as MAKEUP CLASS on every timetable."
        actions={<ExportButtons onExport={(type) => tt.makeupReport(type).catch((e) => flash(e.message))} />}
      />
      <Toast message={toast} />
      <div className="afac-tabs mb-3">
        {TABS.map(([k, l]) => <button key={k} type="button" className={`afac-tab ${tab === k ? 'is-active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'requests' && <Requests flash={flash} />}
      {tab === 'sessions' && <Sessions flash={flash} />}
      {tab === 'syllabus' && <SyllabusProgress />}
    </AcademicShell>
  );
}

function Requests({ flash }) {
  const [status, setStatus] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const load = useCallback(() => {
    setLoading(true);
    setError('');
    tt.listMakeup({ status }).then((d) => setItems(d.items || [])).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [status]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div className="tt-chip-row mb-3">
        {['', ...tt.MAKEUP_STATUSES].map((s) => <button key={s || 'all'} type="button" className={`tt-chip ${status === s ? 'is-on' : ''}`} onClick={() => setStatus(s)}>{s || 'All'}</button>)}
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        empty={<p className="text-sm tdash-muted">No makeup applications{status ? ` with status ${status}` : ''}.</p>}
        columns={[
          { key: 'no', label: 'Application', render: (r) => <><strong>{r.requestNo}</strong><div className="text-xs tdash-muted">{new Date(r.createdAt).toLocaleDateString()}</div></> },
          { key: 'teacher', label: 'Teacher', render: (r) => <>{r.teacher?.name}<div className="text-xs tdash-muted">{r.department}</div></> },
          { key: 'course', label: 'Course', render: (r) => <>{r.course.code} {r.course.title}<div className="text-xs tdash-muted">{r.sections.join(' + ')} · {r.semester}</div></> },
          { key: 'syl', label: 'Syllabus', render: (r) => <span className="whitespace-nowrap">{r.completedTopics}/{r.totalTopics} topics</span> },
          { key: 'need', label: 'Asked', render: (r) => <span className="whitespace-nowrap">{r.classesRequired} · {r.mode}</span> },
          { key: 'sessions', label: 'Sessions', render: (r) => <span className="text-xs whitespace-nowrap">{r.sessions.Scheduled} booked · {r.sessions.Completed} held</span> },
          { key: 'status', label: 'Status', render: (r) => <StatusTag status={r.status} /> },
          { key: 'a', label: '', render: (r) => <button type="button" className="afac-view" onClick={() => setOpen(r._id)}>Open</button> },
        ]}
      />
      {open && <RequestModal id={open} flash={flash} onClose={() => setOpen(null)} onChanged={load} />}
    </>
  );
}

function RequestModal({ id, flash, onClose, onChanged }) {
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState(null); // review | reject | schedule
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { tt.getMakeup(id).then((d) => setData(d.item)).catch((e) => setErr(e.message)); }, [id]);
  useEffect(() => { load(); }, [load]);

  async function act(fn, message) {
    setBusy(true);
    try { await fn(); flash(message); setMode(null); load(); onChanged(); } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  if (err) return <Modal title="Makeup application" onClose={onClose}><ErrorState message={err} /></Modal>;
  if (!data) return <Modal title="Makeup application" onClose={onClose}><LoadingState /></Modal>;
  const r = data;
  const waiting = ['Pending', 'Under Review'].includes(r.status);
  const canReview = can('dept.makeup.review') || can('admin.makeup.approve');
  return (
    <Modal title={`${r.requestNo} · ${r.course.code} ${r.course.title}`} subtitle={`${r.teacher?.name} · ${r.program} · ${r.sections.join(' + ')} · ${r.semester}`} onClose={onClose} wide>
      <div className="flex flex-wrap gap-2 items-center mb-3"><StatusTag status={r.status} /><ProgressBar stats={r.syllabus} /></div>
      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm mb-3">
        <div><dt className="tdash-muted text-xs">Topics</dt><dd>{r.completedTopics} completed of {r.totalTopics} · {r.remainingTopics} remaining</dd></div>
        <div><dt className="tdash-muted text-xs">Asked for</dt><dd>{r.classesRequired} class(es) · {r.estimatedHours} h · {r.mode}</dd></div>
        <div><dt className="tdash-muted text-xs">Preferred</dt><dd>{r.preferredDays.join(', ') || 'Any day'} {r.preferredSlots.length ? `· ${r.preferredSlots.join(', ')}` : ''}</dd></div>
        <div><dt className="tdash-muted text-xs">Reason ({r.reasonType})</dt><dd>{r.reason}</dd></div>
        {r.remarks && <div className="sm:col-span-2"><dt className="tdash-muted text-xs">Remarks</dt><dd>{r.remarks}</dd></div>}
        {r.review.by && <div className="sm:col-span-2"><dt className="tdash-muted text-xs">Coordinator review ({r.review.by})</dt><dd>{r.review.remarks || '—'}{r.review.recommendedSlots ? ` · Recommends: ${r.review.recommendedSlots}` : ''}</dd></div>}
        {r.decision.by && <div className="sm:col-span-2"><dt className="tdash-muted text-xs">Decision ({r.decision.by})</dt><dd>{r.status === 'Rejected' ? `Rejected: ${r.decision.reason}` : r.decision.reason || 'Approved'}</dd></div>}
      </dl>

      <div className="flex flex-wrap gap-2 mb-3">
        {waiting && canReview && <button type="button" className="tdash-btn-ghost" onClick={() => { setMode('review'); setForm({ remarks: '', recommendedSlots: '' }); }}>Review / recommend</button>}
        {waiting && can('admin.makeup.approve') && <button type="button" className="tdash-btn-primary" disabled={busy} onClick={() => act(() => tt.decideMakeup(id, { decision: 'Approved' }), 'Approved: the teacher was notified')}>Approve</button>}
        {waiting && can('admin.makeup.approve') && <button type="button" className="tdash-btn-ghost" onClick={() => { setMode('reject'); setForm({ reason: '' }); }}>Reject</button>}
        {['Approved', 'Scheduled'].includes(r.status) && can('admin.makeup.schedule') && <button type="button" className="tdash-btn-primary" onClick={() => setMode('schedule')}>Schedule sessions</button>}
        {['Pending', 'Under Review', 'Approved', 'Scheduled'].includes(r.status) && (can('admin.makeup.approve') || can('admin.makeup.schedule')) && (
          <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => { const reason = window.prompt('Reason for cancelling this application (future sessions are cancelled too):'); if (reason !== null) act(() => tt.cancelMakeup(id, reason), 'Application cancelled'); }}>Cancel application</button>
        )}
      </div>

      {mode === 'review' && (
        <form className="tdash-card mb-3" onSubmit={(e) => { e.preventDefault(); act(() => tt.reviewMakeup(id, form), 'Review saved'); }}>
          <FormGrid>
            <Field label="Remarks (syllabus check, reason verified…)" className="sm:col-span-2"><textarea className="feham-field" rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} maxLength={1000} /></Field>
            <Field label="Recommended days / slots" className="sm:col-span-2"><input className="feham-field" value={form.recommendedSlots} onChange={(e) => setForm({ ...form, recommendedSlots: e.target.value })} placeholder="e.g. Friday 9:00 AM–12:00 PM" maxLength={500} /></Field>
          </FormGrid>
          <button type="submit" className="tdash-btn-primary mt-2" disabled={busy}>Save review</button>
        </form>
      )}
      {mode === 'reject' && (
        <form className="tdash-card mb-3" onSubmit={(e) => { e.preventDefault(); act(() => tt.decideMakeup(id, { decision: 'Rejected', reason: form.reason }), 'Rejected: the teacher was notified'); }}>
          <Field label="Reason for rejection" required><textarea className="feham-field" rows={2} value={form.reason} onChange={(e) => setForm({ reason: e.target.value })} required maxLength={1000} /></Field>
          <button type="submit" className="tdash-btn-primary mt-2" disabled={busy}>Reject application</button>
        </form>
      )}
      {mode === 'schedule' && <Scheduler request={r} onDone={(m) => { flash(m); setMode(null); load(); onChanged(); }} />}

      <h3 className="font-semibold text-sm mt-2 mb-1">Sessions</h3>
      {r.sessions.length === 0 ? <p className="text-sm tdash-muted">None booked yet.</p> : <SessionTable rows={r.sessions} flash={flash} onChanged={() => { load(); onChanged(); }} />}

      <h3 className="font-semibold text-sm mt-3 mb-1">History</h3>
      <ul className="text-xs space-y-0.5">{r.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()} — {h.status}{h.note ? `: ${h.note}` : ''}</li>)}</ul>
    </Modal>
  );
}

/** Weekly availability + recurrence -> preview of every date (clashes shown) -> book. */
function Scheduler({ request, onDone }) {
  const shifts = useShifts();
  const [weekOf, setWeekOf] = useState(tt.isoToday());
  const [gridData, setGridData] = useState(null);
  const [form, setForm] = useState({ recurrence: request.mode === 'Weekly recurring' ? 'weekly' : 'once', startDate: tt.isoToday(), count: request.classesRequired || 1, weekdays: request.preferredDayNumbers || [], dates: '', start: '', end: '', title: `Makeup: ${request.course.code} ${request.course.title}` });
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setGridData(null); tt.grid(request.offeringId, weekOf).then(setGridData).catch((e) => setMsg(e.message)); }, [request.offeringId, weekOf]);

  async function preview() {
    setBusy(true);
    setMsg('');
    try {
      const res = await tt.previewMakeup(request._id, {
        recurrence: form.recurrence, startDate: form.startDate, count: Number(form.count), weekdays: form.weekdays,
        dates: form.dates.split(/[\s,]+/).filter(Boolean), startMin: tt.toMin(form.start), endMin: tt.toMin(form.end),
      });
      setRows(res.sessions.map((s) => ({ ...s, start: tt.toHHMM(s.startMin), end: tt.toHHMM(s.endMin) })));
      if (!res.ok) setMsg('Some dates are not available: change their date, slot or room, then book.');
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  }

  async function book() {
    setBusy(true);
    setMsg('');
    try {
      const res = await tt.scheduleMakeup(request._id, { title: form.title, sessions: rows.map((r) => ({ date: r.date, startMin: tt.toMin(r.start), endMin: tt.toMin(r.end), roomId: r.roomId })) });
      onDone(`${res.sessions.length} makeup session(s) booked; teacher and students notified`);
    } catch (e) {
      if (e.data?.sessions) setRows(e.data.sessions.map((s) => ({ ...s, start: tt.toHHMM(Number(s.startMin)), end: tt.toHHMM(Number(s.endMin)), rooms: s.rooms?.length ? s.rooms : (rows.find((x) => x.date === s.date)?.rooms || []) })));
      setMsg(e.message);
    } finally { setBusy(false); }
  }

  // The slots offered depend on the weekday: the first chosen date decides (each date can still be changed in step 3).
  const slotDate = (form.recurrence === 'custom' ? form.dates.split(/[\s,]+/).find((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : '') || form.startDate;
  const setRow = (i, patch) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch, problems: [] } : r)));
  return (
    <div className="tdash-card mb-3">
      <h3 className="font-semibold text-sm mb-2">1 · Find free time</h3>
      <label className="text-xs">Week of <input type="date" className="feham-field" value={weekOf} onChange={(e) => setWeekOf(e.target.value)} /></label>
      {!gridData ? <LoadingState /> : (
        <div className="overflow-x-auto mt-2">
          <table className="tt-avail">
            <thead><tr><th>Date</th>{gridData.days[0]?.slots.map((s) => <th key={s.key}>{s.time}</th>)}</tr></thead>
            <tbody>
              {gridData.days.map((d) => (
                <tr key={d.date}>
                  <th className="whitespace-nowrap">{tt.fmtDate(d.date)}{d.week ? <div className="font-normal">Week {d.week.week}</div> : null}</th>
                  {d.slots.map((s) => (
                    <td key={s.key} className={`tt-cell ${s.available ? 'is-free' : 'is-busy'}`} onClick={s.available ? () => setForm({ ...form, recurrence: form.recurrence === 'custom' ? 'custom' : form.recurrence, startDate: d.date, start: tt.toHHMM(s.start), end: tt.toHHMM(s.end), dates: form.recurrence === 'custom' ? [...new Set([...form.dates.split(/[\s,]+/).filter(Boolean), d.date])].join(', ') : form.dates }) : undefined}>
                      {s.available ? `Free · ${s.rooms.length} room(s)` : <><span>Busy</span><ul>{s.conflicts.slice(0, 2).map((c, i) => <li key={i}>{c.message}</li>)}</ul></>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs tdash-muted">Class size {gridData.size} · click a green cell to use its date and time below.</p>
        </div>
      )}

      <h3 className="font-semibold text-sm mt-3 mb-2">2 · Dates and time</h3>
      <FormGrid>
        <Field label="Repeat">
          <select className="feham-field" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
            <option value="once">One-time class</option><option value="weekly">Every week</option><option value="weekdays">Selected weekdays</option><option value="custom">Custom dates</option>
          </select>
        </Field>
        {form.recurrence !== 'custom' && <Field label="Starting date"><input type="date" className="feham-field" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>}
        {['weekly', 'weekdays'].includes(form.recurrence) && <Field label="Number of makeup lectures"><input type="number" min="1" max="60" className="feham-field" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></Field>}
        {form.recurrence === 'weekdays' && (
          <Field label="Weekdays" className="sm:col-span-2">
            <div className="tt-chip-row">{[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button key={d} type="button" className={`tt-chip ${form.weekdays.includes(d) ? 'is-on' : ''}`} onClick={() => setForm({ ...form, weekdays: form.weekdays.includes(d) ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d] })}>{tt.DAY_SHORT[d]}</button>
            ))}</div>
          </Field>
        )}
        {form.recurrence === 'custom' && <Field label="Dates (YYYY-MM-DD, comma separated)" className="sm:col-span-2"><input className="feham-field" value={form.dates} onChange={(e) => setForm({ ...form, dates: e.target.value })} placeholder="2027-01-08, 2027-01-12" /></Field>}
        <Field label="Time slot"><SlotSelect shifts={shifts} shift={gridData?.shift || 'Regular'} date={slotDate} start={form.start} end={form.end} onChange={(t) => setForm({ ...form, ...t })} /></Field>
        <Field label="Makeup class name" className="sm:col-span-2"><input className="feham-field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} /></Field>
      </FormGrid>
      <button type="button" className="tdash-btn-ghost mt-2" disabled={busy || !form.start || !form.end} onClick={preview}>Check every date</button>

      {rows && (
        <>
          <h3 className="font-semibold text-sm mt-3 mb-2">3 · Review and book ({rows.length} session{rows.length === 1 ? '' : 's'})</h3>
          <div className="overflow-x-auto">
            <table className="afac-table w-full">
              <thead><tr className="text-left tdash-muted border-b"><th className="py-1">Date</th><th>Slot</th><th>Room</th><th>Check</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b align-top">
                    <td className="py-1"><input type="date" className="feham-field" value={r.date} onChange={(e) => setRow(i, { date: e.target.value })} /></td>
                    <td><SlotSelect shifts={shifts} shift={gridData?.shift || 'Regular'} date={r.date} start={r.start} end={r.end} onChange={(t) => setRow(i, t)} /></td>
                    <td>
                      <select className="feham-field" value={r.roomId || ''} onChange={(e) => setRow(i, { roomId: e.target.value })}>
                        <option value="">Choose</option>
                        {(r.rooms || []).map((x) => <option key={x._id} value={x._id}>{x.roomNumber} · {x.capacity} seats</option>)}
                        {r.roomId && !(r.rooms || []).some((x) => String(x._id) === String(r.roomId)) && <option value={r.roomId}>Current room</option>}
                      </select>
                    </td>
                    <td>{r.problems?.length ? <Conflicts list={r.problems} /> : <span className="text-emerald-700 text-xs font-semibold">Free</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="tdash-btn-primary mt-2" disabled={busy || rows.some((r) => r.problems?.length || !r.roomId)} onClick={book}>{busy ? 'Booking…' : 'Book sessions'}</button>
        </>
      )}
      {msg && <p className="text-sm text-amber-800 mt-2">{msg}</p>}
    </div>
  );
}

function SessionTable({ rows, flash, onChanged }) {
  const { can } = useAuth();
  const [moving, setMoving] = useState(null);
  const [viewing, setViewing] = useState(null);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="afac-table w-full">
          <thead><tr className="text-left tdash-muted border-b"><th className="py-1">Date</th><th>Time</th><th>Course</th><th>Room</th><th>Status</th><th>Attendance</th><th /></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s._id} className="border-b">
                <td className="py-1 whitespace-nowrap">{tt.fmtDate(s.date)}</td>
                <td className="whitespace-nowrap">{s.time}</td>
                <td>{s.course.code} <MakeupBadge /></td>
                <td>{s.room?.roomNumber}</td>
                <td><StatusTag status={s.status} /></td>
                <td>{s.attendanceTaken ? `${s.attendanceCount} marked` : '—'}</td>
                <td>
                  <RowActions>
                    <button type="button" className="afac-view" onClick={() => setViewing(s._id)}>View</button>
                    {s.status === 'Scheduled' && can('admin.makeup.schedule') && <button type="button" className="tdash-btn-ghost" onClick={() => setMoving(s)}>Reschedule</button>}
                    {s.status === 'Scheduled' && can('admin.makeup.schedule') && (
                      <button type="button" className="tdash-btn-ghost" onClick={async () => { const reason = window.prompt('Reason for cancelling this makeup class:'); if (reason === null) return; try { await tt.cancelSession(s._id, reason); flash('Session cancelled; teacher and students notified'); onChanged(); } catch (e) { flash(e.message); } }}>Cancel</button>
                    )}
                  </RowActions>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {moving && <RescheduleModal session={moving} onClose={() => setMoving(null)} onDone={(m) => { flash(m); setMoving(null); onChanged(); }} />}
      {viewing && <SessionView id={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function RescheduleModal({ session, onClose, onDone }) {
  const shifts = useShifts();
  const [form, setForm] = useState({ date: session.date, start: tt.toHHMM(session.startMin), end: tt.toHHMM(session.endMin), roomId: session.room?._id || '' });
  const [rooms, setRooms] = useState([]);
  const [problems, setProblems] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { tt.listClassrooms({ status: 'Active' }).then((d) => setRooms(d.items || [])).catch(() => {}); }, []);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setProblems(null);
    try {
      await tt.rescheduleSession(session._id, { date: form.date, startMin: tt.toMin(form.start), endMin: tt.toMin(form.end), roomId: form.roomId });
      onDone('Makeup class rescheduled; teacher and students notified');
    } catch (err) { setProblems(err.data?.sessions?.[0]?.problems || [{ message: err.message }]); } finally { setBusy(false); }
  }
  return (
    <Modal title={`Reschedule ${session.course.code} makeup class`} subtitle={`Now ${tt.fmtDate(session.date)} ${session.time}, room ${session.room?.roomNumber}`} onClose={onClose}>
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Date"><input type="date" className="feham-field" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></Field>
          <Field label="Room"><select className="feham-field" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>{rooms.map((r) => <option key={r._id} value={r._id}>{r.roomNumber} · {r.capacity} seats</option>)}</select></Field>
          <Field label="Time slot"><SlotSelect shifts={shifts} shift={session.shift} date={form.date} start={form.start} end={form.end} onChange={(t) => setForm({ ...form, ...t })} /></Field>
        </FormGrid>
        <Conflicts list={problems} />
        <footer className="afac-modal-foot"><button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="tdash-btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Reschedule'}</button></footer>
      </form>
    </Modal>
  );
}

/** Read-only roster with attendance and the topics covered (admins and coordinators monitor; teachers mark). */
export function SessionView({ id, onClose }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { tt.getSession(id).then(setData).catch((e) => setErr(e.message)); }, [id]);
  return (
    <Modal title="Makeup class" subtitle={data ? `${data.item.course.code} ${data.item.course.title} · ${tt.fmtDate(data.item.date)} ${data.item.time} · room ${data.item.room?.roomNumber}` : ''} onClose={onClose} wide>
      {err && <ErrorState message={err} />}
      {!data && !err && <LoadingState />}
      {data && (
        <>
          <p className="mb-2"><StatusTag status={data.item.status} /></p>
          <h3 className="font-semibold text-sm mb-1">Attendance</h3>
          <ul className="text-sm space-y-0.5 mb-3">{data.students.map((s) => <li key={s._id} className="flex justify-between gap-2"><span>{s.name} <span className="tdash-muted text-xs">{s.registrationNo}</span></span>{s.status ? <StatusTag status={s.status} /> : <span className="tdash-muted text-xs">not marked</span>}</li>)}</ul>
          <h3 className="font-semibold text-sm mb-1">Topics covered in this class</h3>
          <ul className="text-sm list-disc pl-5">{data.topics.filter((t) => t.coveredHere).map((t) => <li key={t._id}>{t.title}</li>)}</ul>
          {!data.topics.some((t) => t.coveredHere) && <p className="text-sm tdash-muted">None recorded yet.</p>}
        </>
      )}
    </Modal>
  );
}

function Sessions({ flash }) {
  const [status, setStatus] = useState('Scheduled');
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setItems(null); tt.listSessions({ status }).then((d) => setItems(d.items || [])).catch((e) => setError(e.message)); }, [status]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div className="tt-chip-row mb-3">{['Scheduled', 'Completed', 'Cancelled', ''].map((s) => <button key={s || 'all'} type="button" className={`tt-chip ${status === s ? 'is-on' : ''}`} onClick={() => setStatus(s)}>{s || 'All'}</button>)}</div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!items ? <LoadingState /> : items.length === 0 ? <p className="text-sm tdash-muted">No makeup sessions.</p> : <div className="tdash-card"><SessionTable rows={items} flash={flash} onChanged={load} /></div>}
    </>
  );
}

function SyllabusProgress() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { tt.syllabusProgress().then((d) => setItems(d.items || [])).catch((e) => setError(e.message)); }, []);
  if (error) return <ErrorState message={error} />;
  return (
    <DataTable
      loading={!items}
      rows={(items || []).map((x) => ({ ...x, _id: x.offeringId }))}
      empty={<p className="text-sm tdash-muted">No course offerings in the current semester.</p>}
      columns={[
        { key: 'course', label: 'Course', render: (r) => <><strong>{r.course.code}</strong> {r.course.title}<div className="text-xs tdash-muted">{r.program} {r.section}</div></> },
        { key: 'teacher', label: 'Teacher', render: (r) => r.teacher },
        { key: 'done', label: 'Topics', render: (r) => <span className="text-xs whitespace-nowrap">{r.completed} done · {r.inProgress} in progress · {r.remaining} left</span> },
        { key: 'pct', label: 'Completion', render: (r) => <ProgressBar stats={r} /> },
      ]}
    />
  );
}
