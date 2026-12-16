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
import * as tt from '../../lib/timetableStore';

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
      <PageHead title="Classrooms" subtitle="Room numbers run floor by floor: 1C1–1C10 on floor 1 up to 5C1–5C10 on floor 5. A class only gets a room that seats all its students." actions={canManage && <PrimaryAdd label="Add classroom" onClick={() => open()} />} />
      <Toast message={toast} />
      <div className="flex flex-wrap gap-2 mb-3 items-end">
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
              <Field label="Seating capacity (max 25)" required><input className="feham-field" type="number" min="1" max="25" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} required /></Field>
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

/** Availability grid for one offering: pick a free day/slot (green), then a room that seats the class. */
export function SlotPicker({ offeringId, current, onDone, onCancel }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(null);
  const [roomId, setRoomId] = useState('');
  const [saving, setSaving] = useState(false);
  const [clash, setClash] = useState(null);

  useEffect(() => { tt.grid(offeringId).then(setData).catch((e) => setErr(e.message)); }, [offeringId]);

  async function confirm() {
    setSaving(true);
    setClash(null);
    try {
      const body = { day: pick.day, slotKey: pick.key, roomId };
      if (current) await tt.updateSchedule(current._id, body);
      else await tt.createSchedule({ offeringId, ...body });
      onDone(current ? 'Class moved; the teacher and students were notified' : 'Class added to the timetable; the teacher and students were notified');
    } catch (e) { setClash(e); } finally { setSaving(false); }
  }

  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  const slotKeys = data.days[0]?.slots.map((s) => ({ key: s.key, label: s.label, time: s.time })) || [];
  return (
    <div>
      <p className="text-sm mb-2"><strong>{data.offering.label}</strong> · {data.offering.teacher || 'no teacher'} · {data.offering.sections.join(' + ')} · {data.shift} shift · {data.size} students</p>
      {current && <p className="text-xs tdash-muted mb-2">Now: {current.dayName} {current.time}, room {current.room?.roomNumber}</p>}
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
          <button type="button" className="tdash-btn-primary" disabled={saving || !roomId} onClick={confirm}>{saving ? 'Saving…' : current ? 'Move class' : 'Add to timetable'}</button>
        </div>
      )}
      {clash && <div className="mt-2 text-sm text-red-700">{clash.message}<Conflicts list={clash.data?.conflicts} /></div>}
      <div className="mt-4 text-right"><button type="button" className="tdash-btn-ghost" onClick={onCancel}>Close</button></div>
    </div>
  );
}

export function AdminTimetablePage() {
  const { can } = useAuth();
  const canManage = can('admin.timetable.manage');
  const { toast, flash } = useFlash();
  const [lookups, setLookups] = useState({ semesters: [], sections: [], teachers: [] });
  const [rooms, setRooms] = useState([]);
  const [view, setView] = useState({ mode: 'section', semesterId: '', sectionId: '', teacherId: '', roomId: '' });
  const [entries, setEntries] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(null); // { offeringId, current }

  useEffect(() => {
    api.fetchLookups().then((l) => {
      setLookups(l);
      setView((v) => ({ ...v, semesterId: v.semesterId || l.semesters?.[0]?._id || '' }));
    }).catch((e) => setError(e.message));
    tt.listClassrooms({ status: 'Active' }).then((d) => setRooms(d.items || [])).catch(() => {});
  }, []);

  const sections = (lookups.sections || []).filter((s) => !view.semesterId || String(s.semesterId) === String(view.semesterId));
  const section = sections.find((s) => s._id === view.sectionId);

  const load = useCallback(() => {
    if (!view.semesterId) return undefined;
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
    if (!window.confirm(`Remove ${o.course.code} from the timetable? The teacher and students are notified.`)) return;
    try { await tt.deleteSchedule(o.schedule._id); flash('Removed from the timetable'); load(); } catch (e) { flash(e.message); }
  }

  const days = view.mode === 'section' ? SHIFT_DAYS[section?.shift || 'Regular'] : ALL_DAYS;
  return (
    <AcademicShell>
      <PageHead title="Timetable" subtitle="Regular classes: Monday–Saturday, Slot 1 9:00–12:00 (break 10:30–11:00) and Slot 2 12:30–3:30 (break 1:30–2:00). Weekend classes: Saturday–Sunday, 9:00–2:00 and 3:00–8:00. One regular class per subject per week." />
      <Toast message={toast} />
      <div className="tdash-card mb-3 flex flex-wrap gap-2 items-end">
        <label className="text-xs">Semester
          <select className="feham-field" value={view.semesterId} onChange={(e) => setView({ ...view, semesterId: e.target.value, sectionId: '' })}>
            {(lookups.semesters || []).length === 0 && <option value="">No upcoming or active semester</option>}
            {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </label>
        <div className="tt-chip-row" role="tablist" aria-label="View by">
          {[['section', 'By section'], ['teacher', 'By teacher'], ['room', 'By room']].map(([k, l]) => (
            <button key={k} type="button" className={`tt-chip ${view.mode === k ? 'is-on' : ''}`} onClick={() => setView({ ...view, mode: k })}>{l}</button>
          ))}
        </div>
        {view.mode === 'section' && (
          <label className="text-xs">Section
            <select className="feham-field" value={view.sectionId} onChange={(e) => setView({ ...view, sectionId: e.target.value })}>
              <option value="">Choose a section</option>
              {sections.map((s) => <option key={s._id} value={s._id}>{s.name} · semester {s.semesterNumber || 1} · {s.shift || 'Regular'}</option>)}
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
      {error && <ErrorState message={error} onRetry={load} />}
      {loading ? <LoadingState /> : (
        <>
          <div className="tdash-card mb-4"><WeekGrid items={entries} days={days} emptyText="Free" onItem={canManage ? (x) => setPicking({ offeringId: x.offeringId, current: x }) : undefined} /></div>
          {view.mode === 'section' && view.sectionId && (
            <DataTable
              rows={offerings}
              empty={<p className="text-sm tdash-muted">No planned or active course offerings for this section. Use Class Sections → Offer courses first.</p>}
              columns={[
                { key: 'course', label: 'Course', render: (o) => <><strong>{o.course.code}</strong> {o.course.title}</> },
                { key: 'teacher', label: 'Teacher', render: (o) => o.teacher?.name || <span className="text-amber-700">Not allocated</span> },
                { key: 'when', label: 'Regular class', render: (o) => (o.schedule ? `${o.schedule.dayName} ${o.schedule.time} · ${o.schedule.room}` : <span className="tdash-muted">Not timetabled</span>) },
                {
                  key: 'a', label: 'Actions', render: (o) => (canManage ? (
                    <RowActions>
                      <button type="button" className="afac-view" disabled={!o.teacher} title={o.teacher ? '' : 'Allocate a teacher first'} onClick={() => setPicking({ offeringId: o._id, current: o.schedule ? entries.find((x) => x._id === o.schedule._id) : null })}>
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
      {picking && (
        <Modal title={picking.current ? 'Move regular class' : 'Schedule regular class'} subtitle="Green = teacher, section, students and a big-enough room are all free" onClose={() => setPicking(null)} wide>
          <SlotPicker offeringId={picking.offeringId} current={picking.current} onCancel={() => setPicking(null)} onDone={(m) => { flash(m); setPicking(null); load(); }} />
        </Modal>
      )}
    </AcademicShell>
  );
}
