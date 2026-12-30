/**
 * Admin: classrooms (50 rooms, 1C1–5C10) and the official weekly timetable (spec v2 Phase 9).
 * Every placement goes through the server, which checks teacher, section, student and room clashes and room capacity.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, StatusPill, DataTable, Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, ErrorState,
} from '../../components/admin/AcademicUI';
import { LoadingState } from '../../components/ui';
import WeekGrid, { MakeupBadge } from '../../components/timetable/WeekGrid';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../lib/academicStore';
import { TermPlanStrip } from '../../components/timetable/ClassPlan';
import * as tt from '../../lib/timetableStore';
import TimetableSheet from './TimetableSheet';

const SHIFT_DAYS = { Regular: [1, 2, 3, 4, 5, 6], Weekend: [6, 0] };
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0];

/** The server's clash list as readable lines. */
export function Conflicts({ list }) {
  if (!list?.length) return null;
  return <ul className="tt-problems">{list.map((c, i) => <li key={i}>{c.message}</li>)}</ul>;
}

/* ───────── Classrooms ───────── */

export function AdminClassroomsPage() {
  const { can } = useAuth();
  const canManage = can('admin.classrooms.manage');
  const { toast, flash } = useFlash();
  const [filters, setFilters] = useState({ floor: '', status: '', search: '' });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [affected, setAffected] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    tt.listClassrooms(filters).then((d) => setItems(d.items || [])).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [filters]);
  useEffect(() => { load(); }, [load]);

  function open(row) {
    setEditing(row || 'new');
    setForm(row ? { roomNumber: row.roomNumber, building: row.building, floor: row.floor, capacity: row.capacity, facilities: (row.facilities || []).join(', '), status: row.status }
      : { roomNumber: '', building: 'Main Block', floor: 1, capacity: 25, facilities: 'Whiteboard, Multimedia projector', status: 'Active' });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, floor: Number(form.floor), capacity: Number(form.capacity), facilities: String(form.facilities || '').split(',').map((x) => x.trim()).filter(Boolean) };
      const res = editing === 'new' ? await tt.createClassroom(body) : await tt.updateClassroom(editing._id, body);
      flash(res.message || 'Classroom saved');
      if (res.affected && (res.affected.regular.length || res.affected.makeup.length)) setAffected({ room: res.item, ...res.affected });
      setEditing(null);
      load();
    } catch (err) { flash(err.message); } finally { setSaving(false); }
  }

  async function toggle(row) {
    try {
      const res = await tt.updateClassroom(row._id, { status: row.status === 'Active' ? 'Inactive' : 'Active' });
      flash(res.message || `Room ${row.roomNumber} is ${res.item.status}`);
      if (res.affected && (res.affected.regular.length || res.affected.makeup.length)) setAffected({ room: res.item, ...res.affected });
      load();
    } catch (err) { flash(err.message); }
  }

  const totals = useMemo(() => ({ active: items.filter((r) => r.status === 'Active').length, seats: items.filter((r) => r.status === 'Active').reduce((n, r) => n + r.capacity, 0) }), [items]);

  return (
    <AcademicShell>
      <PageHead title="Classrooms" subtitle="Room numbers run floor by floor: 1C1–1C10 on floor 1 up to 5C1–5C10 on floor 5. Each room seats 25–50 students, and a class only gets a room that seats all its students." actions={canManage && <PrimaryAdd label="Add classroom" onClick={() => open()} />} />
      <Toast message={toast} />
      <div className="m-filters flex flex-wrap gap-2 mb-3 items-end">
        <label className="text-xs">Floor
          <select className="feham-field" value={filters.floor} onChange={(e) => setFilters({ ...filters, floor: e.target.value })}>
            <option value="">All floors</option>{[1, 2, 3, 4, 5].map((f) => <option key={f} value={f}>Floor {f}</option>)}
          </select>
        </label>
        <label className="text-xs">Status
          <select className="feham-field" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">All</option><option>Active</option><option>Inactive</option>
          </select>
        </label>
        <label className="text-xs">Room
          <input className="feham-field" placeholder="e.g. 3C" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
        </label>
        <p className="text-sm tdash-muted ml-auto">{items.length} rooms · {totals.active} active · {totals.seats} seats</p>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'roomNumber', label: 'Room', render: (r) => <strong>{r.roomNumber}</strong> },
          { key: 'floor', label: 'Floor', render: (r) => `${r.building} · ${r.floor}` },
          { key: 'capacity', label: 'Seats', className: 'text-right', render: (r) => r.capacity },
          { key: 'facilities', label: 'Facilities', render: (r) => <span className="text-xs">{(r.facilities || []).join(', ') || '—'}</span> },
          { key: 'weekly', label: 'Weekly classes', className: 'text-right', render: (r) => r.weeklyClasses },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a', label: 'Actions', render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" onClick={() => setViewing(r)}>Schedule</button>
                {canManage && <button type="button" className="tdash-btn-ghost" onClick={() => open(r)}>Edit</button>}
                {canManage && <button type="button" className="tdash-btn-ghost" onClick={() => toggle(r)}>{r.status === 'Active' ? 'Deactivate' : 'Activate'}</button>}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add classroom' : `Edit ${editing.roomNumber}`} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Room number" required><input className="feham-field" value={form.roomNumber} onChange={(e) => setForm({ ...form, roomNumber: e.target.value })} required maxLength={20} /></Field>
              <Field label="Building"><input className="feham-field" value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })} /></Field>
              <Field label="Floor"><input className="feham-field" type="number" min="0" max="50" value={form.floor} onChange={(e) => setForm({ ...form, floor: e.target.value })} /></Field>
              <Field label="Seating capacity (25–50)" required><input className="feham-field" type="number" min="25" max="50" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} required /></Field>
              <Field label="Facilities (comma separated)" className="sm:col-span-2"><input className="feham-field" value={form.facilities} onChange={(e) => setForm({ ...form, facilities: e.target.value })} /></Field>
              <Field label="Status"><select className="feham-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option>Active</option><option>Inactive</option></select></Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
      {viewing && <RoomScheduleModal room={viewing} onClose={() => setViewing(null)} />}
      {affected && (
        <Modal title={`Reassign classes from ${affected.room.roomNumber}`} subtitle="This room is inactive. Move these classes on the Timetable and Makeup pages." onClose={() => setAffected(null)} wide>
          <ul className="text-sm space-y-1">
            {affected.regular.map((x) => <li key={x._id}>{x.dayName} {x.time} — {x.course.code} {x.course.title} ({x.sections.join(' + ')})</li>)}
            {affected.makeup.map((x) => <li key={x._id}><MakeupBadge /> {x.date} {x.time} — {x.course.code} {x.course.title}</li>)}
          </ul>
        </Modal>
      )}
    </AcademicShell>
  );
}

function RoomScheduleModal({ room, onClose }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { tt.classroomSchedule(room._id).then(setData).catch((e) => setErr(e.message)); }, [room._id]);
  return (
    <Modal title={`Room ${room.roomNumber}`} subtitle={`${room.capacity} seats · weekly regular classes (empty = free) and upcoming makeup classes`} onClose={onClose} wide>
      {err && <ErrorState message={err} />}
      {!data && !err && <LoadingState />}
      {data && (
        <>
          <WeekGrid items={data.regular} days={ALL_DAYS} emptyText="Free" />
          <h3 className="font-semibold mt-4 mb-2 text-sm">Upcoming makeup classes</h3>
          {data.makeup.length === 0 ? <p className="text-sm tdash-muted">None.</p> : (
            <ul className="text-sm space-y-1">{data.makeup.map((m) => <li key={m._id}>{tt.fmtDate(m.date)} {m.time} — {m.course.code} {m.course.title}</li>)}</ul>
          )}
        </>
      )}
    </Modal>
  );
}

/* ───────── Weekly timetable ───────── */

const DURATIONS = [60, 90, 120, 150, 180, 240, 300];
const DAY_LABEL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Places one offering in the weekly timetable: a whole slot from the availability grid (green = teacher, section,
 * students and a big-enough room are all free), or the admin's own day, start time and duration, checked by the server.
 * New classes are drafts until the timetable is published.
 */
export function SlotPicker({ offeringId, current, onDone, onCancel }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(null);
  const [roomId, setRoomId] = useState('');
  const [saving, setSaving] = useState(false);
  const [clash, setClash] = useState(null);
  const [mode, setMode] = useState(current?.slotKey === 'CUSTOM' ? 'custom' : 'slot');
  const [custom, setCustom] = useState(() => ({ day: current?.day ?? '', startTime: current ? tt.toHHMM(current.startMin) : '09:00', duration: current ? current.endMin - current.startMin : 180 }));
  const [checked, setChecked] = useState(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => { tt.grid(offeringId).then(setData).catch((e) => setErr(e.message)); }, [offeringId]);

  async function save(body) {
    setSaving(true);
    setClash(null);
    try {
      if (current) await tt.updateSchedule(current._id, body);
      else await tt.createSchedule({ offeringId, ...body });
      onDone(current
        ? (current.published === false ? 'Draft class moved' : 'Class moved; the teacher and students were notified')
        : 'Class added as a draft. Publish the timetable to send it to the teacher and students.');
    } catch (e) { setClash(e); } finally { setSaving(false); }
  }

  // The first day of the shift, until the admin picks another one.
  const day = custom.day === '' ? data?.days[0]?.day ?? 1 : custom.day;
  async function check() {
    setChecking(true);
    setChecked(null);
    setClash(null);
    try {
      const found = await tt.checkTime({ offeringId, day, startTime: custom.startTime, duration: custom.duration });
      setChecked(found);
      setRoomId(String(found.rooms[0]?._id || ''));
    } catch (e) { setClash(e); } finally { setChecking(false); }
  }
  const change = (patch) => { setCustom({ ...custom, ...patch }); setChecked(null); setClash(null); };

  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  const slotKeys = data.days[0]?.slots.map((s) => ({ key: s.key, label: s.label, time: s.time })) || [];
  return (
    <div>
      <p className="text-sm mb-2"><strong>{data.offering.label}</strong> · {data.offering.teacher || 'no teacher'} · {data.offering.sections.join(' + ')} · {data.shift} shift · {data.size} students</p>
      {current && <p className="text-xs tdash-muted mb-2">Now: {current.dayName} {current.time}, room {current.room?.roomNumber}{current.published === false ? ' (draft)' : ''}</p>}
      <div className="tt-chip-row mb-3" role="tablist" aria-label="How to choose the time">
        {[['slot', 'Standard slots'], ['custom', 'Own time']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} className={`tt-chip ${mode === k ? 'is-on' : ''}`} onClick={() => { setMode(k); setPick(null); setChecked(null); setClash(null); }}>{l}</button>
        ))}
      </div>
      {mode === 'slot' && <>
      <p className="text-xs tdash-muted mb-2">A class takes one whole slot, and its room stays with it until the slot ends.</p>
      <div className="overflow-x-auto">
        <table className="tt-avail">
          <thead><tr><th>Day</th>{slotKeys.map((s) => <th key={s.key}>{s.label}<div className="font-normal">{s.time}</div></th>)}</tr></thead>
          <tbody>
            {data.days.map((d) => (
              <tr key={d.day}>
                <th>{d.name}</th>
                {d.slots.map((s) => {
                  const picked = pick && pick.day === d.day && pick.key === s.key;
                  return (
                    <td
                      key={s.key}
                      className={`tt-cell ${s.available ? 'is-free' : 'is-busy'} ${picked ? 'is-picked' : ''}`}
                      onClick={s.available ? () => { setPick({ day: d.day, key: s.key, label: `${d.name} ${s.time}`, rooms: s.rooms }); setRoomId(String(s.rooms[0]?._id || '')); } : undefined}
                    >
                      {s.available ? <span>Free · {s.rooms.length} room(s)</span> : (
                        <>{!s.rooms.length && !s.conflicts.length ? 'No room seats this class' : 'Busy'}<ul>{s.conflicts.slice(0, 3).map((c, i) => <li key={i}>{c.message}</li>)}</ul></>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pick && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs">Room for {pick.label}
            <select className="feham-field" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              {pick.rooms.map((r) => <option key={r._id} value={r._id}>{r.roomNumber} · {r.capacity} seats · floor {r.floor}</option>)}
            </select>
          </label>
          <button type="button" className="tdash-btn-primary" disabled={saving || !roomId} onClick={() => save({ day: pick.day, slotKey: pick.key, roomId })}>{saving ? 'Saving…' : current ? 'Move class' : 'Add to timetable'}</button>
        </div>
      )}
      </>}

      {mode === 'custom' && (
        <div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">Day
              <select className="feham-field" value={day} onChange={(e) => change({ day: Number(e.target.value) })}>
                {data.days.map((d) => <option key={d.day} value={d.day}>{d.name}</option>)}
              </select>
            </label>
            <label className="text-xs">Start time
              <input className="feham-field" type="time" min="08:00" max="20:00" step="300" value={custom.startTime} onChange={(e) => change({ startTime: e.target.value })} />
            </label>
            <label className="text-xs">Duration
              <select className="feham-field" value={custom.duration} onChange={(e) => change({ duration: Number(e.target.value) })}>
                {[...new Set([...DURATIONS, custom.duration])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{`${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}</option>)}
              </select>
            </label>
            <button type="button" className="tdash-btn-ghost" onClick={check} disabled={checking || !custom.startTime}>{checking ? 'Checking…' : 'Check availability'}</button>
          </div>
          <p className="text-xs tdash-muted mt-1">Any time between 8:00 AM and 9:00 PM. The room, teacher and section are held for exactly this time; a time that touches another class of the same room, teacher or section is refused.</p>
          {checked && (
            <div className={`mt-3 p-3 rounded-lg border ${checked.available ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
              <p className="text-sm font-semibold">{DAY_LABEL[checked.day]} {checked.time} · {checked.size} students — {checked.available ? 'free' : 'not available'}</p>
              <Conflicts list={checked.conflicts} />
              {!checked.conflicts.length && !checked.rooms.length && <p className="text-sm text-red-700">No free room seats {checked.size} students at this time.</p>}
              {checked.available && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="text-xs">Room
                    <select className="feham-field" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                      {checked.rooms.map((r) => <option key={r._id} value={r._id}>{r.roomNumber} · {r.capacity} seats · floor {r.floor}</option>)}
                    </select>
                  </label>
                  <button type="button" className="tdash-btn-primary" disabled={saving || !roomId} onClick={() => save({ day: checked.day, slotKey: 'CUSTOM', startTime: custom.startTime, duration: custom.duration, roomId })}>
                    {saving ? 'Saving…' : current ? 'Move class' : 'Add to timetable'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {clash && <div className="mt-2 text-sm text-red-700" role="alert">{clash.message}<Conflicts list={clash.data?.conflicts} /></div>}
      <div className="mt-4 text-right"><button type="button" className="tdash-btn-ghost" onClick={onCancel}>Close</button></div>
    </div>
  );
}

export function AdminTimetablePage() {
  const { can } = useAuth();
  const canManage = can('admin.timetable.manage');
  const canAllocate = can('admin.allocation.manage');
  const canMakeSection = can('admin.sections.create');
  const canMerge = can('admin.merged.manage');
  const canSplit = can('admin.sections.create') && can('admin.sections.edit');
  const canJoin = can('admin.sections.edit') && can('admin.sections.delete');
  const [sheetKey, setSheetKey] = useState(0);
  const { toast, flash } = useFlash();
  const [lookups, setLookups] = useState({ semesters: [], sections: [], teachers: [], programs: [] });
  const [rooms, setRooms] = useState([]);
  const [view, setView] = useState({ mode: 'program', semesterId: '', programId: '', semesterNumber: '', sectionId: '', teacherId: '', roomId: '' });
  const [entries, setEntries] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(null); // { offeringId, current }
  const [busy, setBusy] = useState(false);
  const [autoResult, setAutoResult] = useState(null);
  const [term, setTerm] = useState(null); // the teaching plan of the chosen session
  useEffect(() => {
    let alive = true;
    setTerm(null);
    if (view.semesterId) tt.calendar(view.semesterId).then((d) => alive && setTerm(d.semesters?.[0] || null)).catch(() => {});
    return () => { alive = false; };
  }, [view.semesterId]);

  const loadLookups = useCallback(() => api.fetchLookups().then((l) => {
    setLookups(l);
    setView((v) => {
      // Opens on the running term with the most sections (the newest one on a tie).
      const busiest = [...(l.semesters || [])].sort((a, b) => (l.sections || []).filter((s) => String(s.semesterId) === String(b._id)).length
        - (l.sections || []).filter((s) => String(s.semesterId) === String(a._id)).length)[0];
      const semesterId = v.semesterId || busiest?._id || '';
      // The program sheet opens on the first program that has a section this term.
      const withSections = (l.programs || []).find((p) => (l.sections || []).some((s) => String(s.programId) === String(p._id) && String(s.semesterId) === String(semesterId)));
      return { ...v, semesterId, programId: v.programId || (v.mode === 'program' ? (withSections || l.programs?.[0])?._id || '' : '') };
    });
  }).catch((e) => setError(e.message)), []);
  useEffect(() => {
    loadLookups();
    tt.listClassrooms({ status: 'Active' }).then((d) => setRooms(d.items || [])).catch(() => {});
  }, [loadLookups]);

  const termSections = (lookups.sections || []).filter((s) => !view.semesterId || String(s.semesterId) === String(view.semesterId));
  const programs = (lookups.programs || []).filter((p) => termSections.some((s) => String(s.programId) === String(p._id)) || String(p._id) === view.programId);
  const allPrograms = lookups.programs || [];
  const sections = termSections
    .filter((s) => !view.programId || String(s.programId) === String(view.programId))
    .filter((s) => !view.semesterNumber || Number(s.semesterNumber || 1) === Number(view.semesterNumber));
  const section = sections.find((s) => s._id === view.sectionId) || termSections.find((s) => s._id === view.sectionId);
  const program = allPrograms.find((p) => p._id === view.programId);

  const load = useCallback(() => {
    if (!view.semesterId || view.mode === 'program') return undefined;
    const filter = { semesterId: view.semesterId };
    if (view.mode === 'section') { if (!view.sectionId) { setEntries([]); setOfferings([]); return undefined; } filter.sectionId = view.sectionId; }
    if (view.mode === 'teacher') { if (!view.teacherId) { setEntries([]); return undefined; } filter.teacherId = view.teacherId; }
    if (view.mode === 'room') { if (!view.roomId) { setEntries([]); return undefined; } filter.roomId = view.roomId; }
    let current = true;
    setLoading(true);
    setError('');
    Promise.all([tt.listSchedule(filter), view.mode === 'section' ? tt.schedulable({ semesterId: view.semesterId, sectionId: view.sectionId }) : Promise.resolve({ items: [] })])
      .then(([s, o]) => { if (current) { setEntries(s.items || []); setOfferings(o.items || []); } })
      .catch((e) => { if (current) setError(e.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [view]);
  useEffect(() => load(), [load]);

  async function remove(o) {
    const draft = o.schedule?.published === false;
    if (!window.confirm(`Remove ${o.course.code} from the timetable?${draft ? '' : ' The teacher and students are notified.'}`)) return;
    try { await tt.deleteSchedule(o.schedule._id); flash('Removed from the timetable'); load(); } catch (e) { flash(e.message); }
  }

  async function assignTeacher(o, teacherId) {
    if (!teacherId) return;
    setBusy(true);
    try {
      await api.createAllocation({ offeringId: o._id, teacherId });
      flash(`Teacher assigned to ${o.course.code}; the section's students joined the course`);
      load();
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  /** Places every unscheduled class of the term (or the chosen section) in a clash-free slot and a room that seats it. */
  async function autoSchedule() {
    const scope = view.mode === 'section' && view.sectionId ? 'this section' : 'every section of this term';
    if (!window.confirm(`Auto-schedule the unscheduled classes of ${scope}? Each class gets a free slot (no teacher, section or student clash) and the smallest free room that seats its students. They are saved as drafts for you to check and publish.`)) return;
    setBusy(true);
    try {
      const r = await tt.autoSchedule({ semesterId: view.semesterId, ...(view.mode === 'section' && view.sectionId ? { sectionId: view.sectionId } : {}) });
      setAutoResult(r);
      load();
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  async function publish() {
    setBusy(true);
    try {
      const r = await tt.publishSchedule({ semesterId: view.semesterId, ...(view.mode === 'section' && view.sectionId ? { sectionId: view.sectionId } : {}) });
      flash(r.published ? `Published ${r.published} class(es); ${r.notified} teacher(s) and student(s) notified` : r.message);
      load();
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  /** Opens a section for the chosen program semester; its curriculum courses are offered automatically. */
  async function createSection() {
    const term = (lookups.semesters || []).find((s) => s._id === view.semesterId);
    if (!term || !program || !view.semesterNumber) return;
    const taken = new Set(termSections.filter((s) => String(s.programId) === String(program._id)).map((s) => s.name));
    const letter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !taken.has(`${program.code}-${view.semesterNumber}${l}`)) || 'Z';
    setBusy(true);
    try {
      const r = await api.createSection({ name: `${program.code}-${view.semesterNumber}${letter}`, programId: program._id, sessionId: term.sessionId, semesterId: term._id, semesterNumber: Number(view.semesterNumber), shift: 'Regular' });
      flash(`Section ${r.item.name} created with ${r.offeringsCreated || 0} curriculum course(s)`);
      await loadLookups();
      setView((v) => ({ ...v, sectionId: r.item._id }));
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  const drafts = entries.filter((x) => x.published === false).length;
  const days = view.mode === 'section' ? SHIFT_DAYS[section?.shift || 'Regular'] : ALL_DAYS;
  const maxSem = Math.max(8, ...(lookups.sections || []).map((s) => s.semesterNumber || 1));
  return (
    <AcademicShell>
      <PageHead
        title="Timetable"
        subtitle={view.mode === 'program'
          ? 'All 8 semesters of a degree on one sheet. Run Autopilot (or Auto-generate), fix anything by clicking it, then Publish. A semester that is not opened yet shows the courses it will teach.'
          : "Pick the program, semester and section, then place each course: a standard slot (Regular: Mon–Sat 9:00–12:00 and 12:30–3:30; Weekend: Sat–Sun 9:00–2:00 and 3:00–8:00) or a custom start time and duration. Teacher, section, student and room clashes and room capacity are checked. New classes stay drafts until you publish."}
        actions={canManage && view.semesterId && view.mode !== 'program' && (
          <>
          <button type="button" className="tdash-btn-ghost" onClick={autoSchedule} disabled={busy} title="Give every unscheduled class a free slot and a room that fits its students">
            Auto-schedule
          </button>
          <button type="button" className="tdash-btn-primary" onClick={publish} disabled={busy || (view.mode === 'section' && !view.sectionId)} title="Send the draft classes to the teachers' and students' timetables">
            {drafts ? `Publish timetable (${drafts} draft${drafts === 1 ? '' : 's'})` : 'Publish timetable'}
          </button>
          </>
        )}
      />
      <Toast message={toast} />
      {term && <TermPlanStrip plan={term} title={`${term.name} plan`} />}
      <div className="tdash-card mb-3 flex flex-wrap gap-2 items-end">
        <label className="text-xs">Session
          <select className="feham-field" value={view.semesterId} onChange={(e) => setView({ ...view, semesterId: e.target.value, sectionId: '' })}>
            {(lookups.semesters || []).length === 0 && <option value="">No upcoming or active semester</option>}
            {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </label>
        <div className="tt-chip-row" role="tablist" aria-label="View by">
          {[['program', 'Program sheet (all semesters)'], ['section', 'By section'], ['teacher', 'By teacher'], ['room', 'By room']].map(([k, l]) => (
            <button key={k} type="button" className={`tt-chip ${view.mode === k ? 'is-on' : ''}`} onClick={() => setView({ ...view, mode: k, ...(k === 'program' && !view.programId ? { programId: allPrograms[0]?._id || '' } : {}) })}>{l}</button>
          ))}
        </div>
        {view.mode === 'section' && (
          <>
            <label className="text-xs">Program
              <select className="feham-field" value={view.programId} onChange={(e) => setView({ ...view, programId: e.target.value, sectionId: '' })}>
                <option value="">All programs</option>
                {(canMakeSection ? allPrograms : programs).map((p) => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}
              </select>
            </label>
            <label className="text-xs">Semester
              <select className="feham-field" value={view.semesterNumber} onChange={(e) => setView({ ...view, semesterNumber: e.target.value, sectionId: '' })}>
                <option value="">All</option>
                {Array.from({ length: maxSem }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Semester {n}</option>)}
              </select>
            </label>
            <label className="text-xs">Section
              <select className="feham-field" value={view.sectionId} onChange={(e) => setView({ ...view, sectionId: e.target.value })}>
                <option value="">{sections.length ? 'Choose a section' : 'No section yet'}</option>
                {sections.map((s) => <option key={s._id} value={s._id}>{s.name} · semester {s.semesterNumber || 1} · {s.shift || 'Regular'}</option>)}
              </select>
            </label>
            {canMakeSection && program && view.semesterNumber && !sections.length && (
              <button type="button" className="tdash-btn-ghost" onClick={createSection} disabled={busy}>Create section {program.code}-{view.semesterNumber}A</button>
            )}
          </>
        )}
        {view.mode === 'program' && (
          <label className="text-xs">Degree program
            <select className="feham-field" value={view.programId} onChange={(e) => setView({ ...view, programId: e.target.value })}>
              {!allPrograms.length && <option value="">No program yet</option>}
              {allPrograms.map((p) => {
                const n = termSections.filter((s) => String(s.programId) === String(p._id)).length;
                return <option key={p._id} value={p._id}>{p.code} · {p.name}{n ? ` (${n} section${n === 1 ? '' : 's'})` : ' (no section this term)'}</option>;
              })}
            </select>
          </label>
        )}
        {view.mode === 'teacher' && (
          <label className="text-xs">Teacher
            <select className="feham-field" value={view.teacherId} onChange={(e) => setView({ ...view, teacherId: e.target.value })}>
              <option value="">Choose a teacher</option>{(lookups.teachers || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </select>
          </label>
        )}
        {view.mode === 'room' && (
          <label className="text-xs">Room
            <select className="feham-field" value={view.roomId} onChange={(e) => setView({ ...view, roomId: e.target.value })}>
              <option value="">Choose a room</option>{rooms.map((r) => <option key={r._id} value={r._id}>{r.roomNumber} · {r.capacity} seats</option>)}
            </select>
          </label>
        )}
      </div>
      {view.mode === 'program' ? (
        <TimetableSheet
          semesterId={view.semesterId}
          programId={view.programId}
          termName={(lookups.semesters || []).find((s) => s._id === view.semesterId)?.name || ''}
          canManage={canManage}
          canMerge={canMerge}
          canAllocate={canAllocate}
          canSplit={canSplit}
          canJoin={canJoin}
          canRename={can('admin.sections.edit')}
          canOpen={can('admin.sections.create')}
          teachers={lookups.teachers || []}
          reloadKey={sheetKey}
          flash={flash}
          onSectionsChanged={loadLookups}
          onEdit={(r) => setPicking({ offeringId: r.merged ? r.merged.hostOfferingId : r.offeringId, current: r.schedule || null })}
        />
      ) : <>
      {error && <ErrorState message={error} onRetry={load} />}
      {loading && !entries.length && !offerings.length ? <LoadingState /> : (
        <>
          {drafts > 0 && <p className="tt-draft-note mb-3" role="status">{drafts} class(es) here are drafts: teachers and students will see them after you press <strong>Publish timetable</strong>.</p>}
          <div className="tdash-card mb-4"><WeekGrid items={entries} days={days} emptyText="Free" onItem={canManage ? (x) => setPicking({ offeringId: x.offeringId, current: x }) : undefined} /></div>
          {view.mode === 'section' && view.sectionId && (
            <DataTable
              rows={offerings}
              empty={<p className="text-sm tdash-muted">No courses for this section yet. Add courses to semester {section?.semesterNumber || 1} of the program on the Curriculum page: they are offered to the section automatically.</p>}
              columns={[
                { key: 'course', label: 'Course', render: (o) => <><strong>{o.course.code}</strong> {o.course.title}{o.combined && <span className="mrg-badge ml-1" title={`Combined: ${o.combined.label}`}>Combined · {o.combined.code}</span>}</> },
                {
                  key: 'teacher', label: 'Teacher', render: (o) => (o.teacher?.name ? o.teacher.name : canAllocate ? (
                    <select className="feham-field" aria-label={`Teacher for ${o.course.code}`} defaultValue="" disabled={busy} onChange={(e) => assignTeacher(o, e.target.value)}>
                      <option value="">Assign a teacher…</option>
                      {(lookups.teachers || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                    </select>
                  ) : <span className="text-amber-700">Not allocated</span>),
                },
                {
                  key: 'when', label: 'Regular class', render: (o) => (o.schedule ? (
                    <>{o.schedule.dayName} {o.schedule.time} · {o.schedule.room}{o.schedule.published === false && <span className="tt-tag tt-draft ml-1">Draft</span>}</>
                  ) : <span className="tdash-muted">Not timetabled</span>),
                },
                {
                  key: 'a', label: 'Actions', render: (o) => (o.combined && !o.combined.host ? <span className="tdash-muted text-xs">Scheduled with the combined class</span> : canManage ? (
                    <RowActions>
                      <button type="button" className="afac-view" disabled={!o.teacher} title={o.teacher ? '' : 'Assign a teacher first'} onClick={() => setPicking({ offeringId: o._id, current: o.schedule ? entries.find((x) => x._id === o.schedule._id) : null })}>
                        {o.schedule ? 'Move' : 'Schedule'}
                      </button>
                      {o.schedule && <button type="button" className="tdash-btn-ghost" onClick={() => remove(o)}>Remove</button>}
                    </RowActions>
                  ) : null),
                },
              ]}
            />
          )}
        </>
      )}
      </>}
      {picking && (
        <Modal title={picking.current ? 'Move regular class' : 'Schedule regular class'} subtitle="Green = the teacher, the section, its students and a big-enough room are free for the whole slot. Or choose your own time." onClose={() => setPicking(null)} wide>
          <SlotPicker offeringId={picking.offeringId} current={picking.current} onCancel={() => setPicking(null)} onDone={(m) => { flash(m); setPicking(null); if (view.mode === 'program') setSheetKey((k) => k + 1); else load(); }} />
        </Modal>
      )}
      {autoResult && (
        <Modal title="Auto-schedule result" subtitle={`${autoResult.scheduled.length} class(es) placed as drafts${autoResult.alreadyScheduled ? ` · ${autoResult.alreadyScheduled} already had a slot` : ''}. Check them in the grid, then publish.`} onClose={() => setAutoResult(null)} wide>
          {autoResult.scheduled.length > 0 && (
            <DataTable
              rows={autoResult.scheduled.map((r) => ({ ...r, _id: r.offeringId }))}
              columns={[
                { key: 'label', label: 'Course', render: (r) => <span>{r.label}<span className="block text-xs text-gray-500">{r.sections}</span></span> },
                { key: 'teacher', label: 'Teacher' },
                { key: 'when', label: 'When', render: (r) => `${r.day} ${r.time}` },
                { key: 'room', label: 'Room', render: (r) => `${r.room} (${r.capacity} seats for ${r.students})` },
              ]}
            />
          )}
          {autoResult.skipped.length > 0 && (
            <div className="mt-4">
              <h3 className="font-semibold text-sm mb-2">Not placed ({autoResult.skipped.length})</h3>
              <ul className="text-sm space-y-1">
                {autoResult.skipped.map((r) => <li key={r.offeringId}><strong>{r.label}</strong> <span className="text-gray-500">{r.sections}</span>: {r.reason}</li>)}
              </ul>
              <p className="text-xs text-gray-500 mt-2">Assign the missing teachers under Course Offerings, then run Auto-schedule again.</p>
            </div>
          )}
          {!autoResult.scheduled.length && !autoResult.skipped.length && <p className="text-sm text-gray-600">Nothing to schedule: every live class of this scope already has its weekly slot.</p>}
        </Modal>
      )}
    </AcademicShell>
  );
}
