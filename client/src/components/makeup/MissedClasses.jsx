/**
 * Classes lost to a holiday or cancelled by the office, and their makeup classes. The office books the makeup here; the
 * server checks the teacher, the room, the section and its students before it is saved, and tells all of them.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DataTable, EmptyState, ErrorState, Field, FormGrid, Modal, Pager, RowActions } from '../admin/AcademicUI';
import { StatusTag } from '../timetable/WeekGrid';
import UserAvatar from '../UserAvatar';
import { usePagedList } from '../../hooks/useCrudList';
import { useAuth } from '../../context/AuthContext';
import * as tt from '../../lib/timetableStore';
import { Conflicts, SlotSelect, useShifts } from './TimeFields';
import { ClassFilters, useClassFilters } from './MissedFilters';

const COUNT_KEY = { 'Makeup Required': 'required', 'Makeup Scheduled': 'scheduled', 'Makeup Completed': 'completed' };

/** The course of a cancelled class: code, title, class, program and faculty. */
export function ClassCell({ r }) {
  return (
    <>
      <strong>{r.course.code}</strong> {r.course.title}
      <div className="text-xs tdash-muted">{[r.program?.code, r.semesterNumber && `Semester ${r.semesterNumber}`, r.sections.join(' + ')].filter(Boolean).join(' · ')}</div>
    </>
  );
}

export function MakeupCell({ r }) {
  const m = r.makeup;
  return <><StatusTag status={r.status} />{m && <div className="text-xs tdash-muted mt-0.5">{tt.fmtDate(m.date)}, {m.time}<br />Room {m.room}</div>}</>;
}

export default function MissedClasses({ flash }) {
  const { can } = useAuth();
  const [status, setStatus] = useState('Makeup Required');
  const [counts, setCounts] = useState(null);
  const [booking, setBooking] = useState(null);
  const state = useClassFilters();
  const { filters } = state;
  const canBook = can('admin.makeup.schedule');
  const canRestore = can('admin.makeup.schedule', 'admin.timetable.manage');
  const fetchPage = useCallback(async (page) => {
    const d = await tt.listMissed({ ...filters, status, ...page });
    setCounts(d.counts);
    return d;
  }, [filters, status]);
  const { items, loading, error, load, pager } = usePagedList(fetchPage);
  const all = counts ? counts.required + counts.scheduled + counts.completed : null;

  async function restore(r) {
    if (!window.confirm(`Hold class ${r.number} of ${r.course.code} on ${tt.fmtDate(r.date)} after all? The teacher and the students are told.`)) return;
    try { await tt.restoreMissed(r._id); flash('The class is back on the timetable; teacher and students notified'); load(); } catch (e) { flash(e.message, 'error'); }
  }

  return (
    <>
      <div className="tt-chip-row mb-3" role="group" aria-label="Makeup status">
        {[...tt.MISSED_STATUSES, ''].map((s) => {
          const n = s ? counts?.[COUNT_KEY[s]] : all;
          return <button key={s || 'all'} type="button" className={`tt-chip ${status === s ? 'is-on' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>{s || 'All'}{n != null && ` (${n})`}</button>;
        })}
      </div>
      <ClassFilters state={state} placeholder="Course, teacher or reason…" />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        filtered={state.filtered}
        empty={<EmptyState title={status === 'Makeup Required' ? 'No class is waiting for a makeup' : 'No cancelled classes'}>Classes lost to a holiday on the University Calendar, or cancelled under Class tracking, appear here by themselves.</EmptyState>}
        columns={[
          { key: 'teacher', label: 'Teacher', render: (r) => (r.teacher ? <span className="with-av"><UserAvatar id={r.teacher._id} name={r.teacher.name} /><span className="min-w-0">{r.teacher.name}<span className="block text-xs tdash-muted">{r.department}</span></span></span> : <span className="tdash-muted">Not assigned</span>) },
          { key: 'course', label: 'Course and class', render: (r) => <><ClassCell r={r} />{r.faculty && <div className="text-xs tdash-muted">{r.faculty}</div>}</> },
          { key: 'date', label: 'Cancelled class', render: (r) => <>Class {r.number} · {tt.fmtDate(r.date)}<div className="text-xs tdash-muted">{r.time}</div></> },
          { key: 'reason', label: 'Reason', render: (r) => <><StatusTag status={r.kind} /><div className="text-xs mt-0.5">{r.reason}</div>{r.cancelledBy && <div className="text-xs tdash-muted">by {r.cancelledBy}</div>}</> },
          { key: 'status', label: 'Makeup', render: (r) => <MakeupCell r={r} /> },
          ...(canBook || canRestore ? [{ key: 'a', label: '', render: (r) => (
            <RowActions>
              {canBook && r.status === 'Makeup Required' && <button type="button" className="tdash-btn-primary" onClick={() => setBooking(r)}>Schedule makeup</button>}
              {canRestore && r.status === 'Makeup Required' && r.kind === 'Cancelled' && <button type="button" className="tdash-btn-ghost" onClick={() => restore(r)}>Undo cancellation</button>}
            </RowActions>
          ) }] : []),
        ]}
      />
      <Pager {...pager} />
      {booking && <BookMakeup item={booking} onClose={() => setBooking(null)} onDone={(m) => { flash(m); setBooking(null); load(); }} />}
    </>
  );
}

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Date and time → the server lists the free rooms (or what clashes) → book. */
function BookMakeup({ item, onClose, onDone }) {
  const shifts = useShifts();
  const [form, setForm] = useState({ date: inDays(1), start: '', end: '', roomId: '' });
  const [checked, setChecked] = useState(null); // { size, shift, session, ok }
  const [problems, setProblems] = useState(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const { date, start, end } = form;

  useEffect(() => {
    if (!date || !start || !end) return undefined;
    const run = ++latest.current;
    const id = setTimeout(async () => {
      setChecking(true);
      try {
        const d = await tt.checkMissed(item._id, { date, startMin: tt.toMin(start), endMin: tt.toMin(end) });
        if (run !== latest.current) return;
        setChecked(d);
        setProblems(d.session.problems);
        setForm((f) => ({ ...f, roomId: (d.session.rooms || []).some((r) => String(r._id) === f.roomId) ? f.roomId : d.session.roomId || '' }));
      } catch (e) { if (run === latest.current) { setChecked(null); setProblems([{ message: e.message }]); } } finally { if (run === latest.current) setChecking(false); }
    }, 300);
    return () => clearTimeout(id);
  }, [item._id, date, start, end]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await tt.scheduleMissed(item._id, { date, startMin: tt.toMin(start), endMin: tt.toMin(end), roomId: form.roomId });
      onDone('Makeup class scheduled; teacher and students notified');
    } catch (err) { setProblems(err.data?.sessions?.[0]?.problems || [{ message: err.message }]); } finally { setBusy(false); }
  }
  const change = (patch) => { setProblems(null); setChecked(null); setForm({ ...form, ...patch }); };
  const rooms = checked?.session.rooms || [];
  return (
    <Modal title="Schedule the makeup class" subtitle={`${item.course.code} ${item.course.title} · ${item.sections.join(' + ')}`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="mk-facts">
          {item.teacher && <span className="with-av"><UserAvatar id={item.teacher._id} name={item.teacher.name} /><strong>{item.teacher.name}</strong></span>}
          <span>Class {item.number} was lost on <strong>{tt.fmtDate(item.date)}</strong>, {item.time}</span>
          <span className="tdash-muted">{item.reason}</span>
        </div>
        <FormGrid>
          <Field label="New date" required><input type="date" className="feham-field" value={date} min={tt.isoToday()} onChange={(e) => change({ date: e.target.value })} required /></Field>
          <Field label="Time" required><SlotSelect shifts={shifts} shift={checked?.shift || 'Regular'} date={date} start={start} end={end} onChange={(t) => change(t)} /></Field>
          <Field label={checked ? `Classroom (class of ${checked.size})` : 'Classroom'} required className="sm:col-span-2">
            <select className="feham-field" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })} disabled={!rooms.length} required>
              <option value="">{checking ? 'Looking for free rooms…' : !start ? 'Choose the date and time first' : rooms.length ? 'Choose a free room' : 'No room is free at this time'}</option>
              {rooms.map((r) => <option key={r._id} value={r._id}>{r.roomNumber} · {r.capacity} seats</option>)}
            </select>
          </Field>
        </FormGrid>
        <div aria-live="polite">
          <Conflicts list={problems} />
          {checked?.ok && !problems?.length && <p className="text-sm text-emerald-700 font-semibold mt-1">Teacher, students and {rooms.length} room(s) are free at this time.</p>}
        </div>
        <footer className="afac-modal-foot"><button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="tdash-btn-primary" disabled={busy || checking || !form.roomId || !!problems?.length}>{busy ? 'Booking…' : 'Schedule makeup'}</button></footer>
      </form>
    </Modal>
  );
}
