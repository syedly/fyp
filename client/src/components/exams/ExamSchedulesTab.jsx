import { useCallback, useEffect, useState } from 'react';
import * as es from '../../lib/examScheduleStore';
import * as academic from '../../lib/academicStore';
import { friendlyError } from '../../lib/api';
import { DataTable, ErrorState, Field, FormActions, FormGrid, Modal, PrimaryAdd, RowActions } from '../admin/AcademicUI';

const TYPES = ['Midterm', 'Final', 'Improvement', 'Makeup'];
const LEVELS = [['university', 'Whole university'], ['faculty', 'Faculty'], ['department', 'Department'], ['program', 'Degree program'], ['class', 'One class']];
const day = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');
const PHASE_STYLE = { Draft: 'bg-gray-100 text-gray-700', Upcoming: 'bg-amber-100 text-amber-800', Ongoing: 'bg-emerald-100 text-emerald-800', Completed: 'bg-sky-100 text-sky-800', Cancelled: 'bg-red-100 text-red-700' };
const idOf = (v) => (v && typeof v === 'object' ? v._id : v) || '';

function scopeText(s) {
  const sc = s.scope || {};
  const base = { university: 'Whole university', faculty: sc.facultyId?.name, department: sc.departmentId?.name, program: sc.programId && `${sc.programId.code} · ${sc.programId.name}`, class: sc.sectionId?.name && `Class ${sc.sectionId.name}` }[sc.level || 'university'] || '';
  return base;
}

function ScheduleForm({ row, sessions, lookups, onClose, onSaved }) {
  const [form, setForm] = useState(row ? {
    sessionId: idOf(row.sessionId), type: row.type, title: row.title, startDate: day(row.startDate), endDate: day(row.endDate), announcementDate: day(row.announcementDate),
    shift: row.shift, description: row.description || '', instructions: row.instructions || '',
    level: row.scope?.level || 'university', facultyId: idOf(row.scope?.facultyId), departmentId: idOf(row.scope?.departmentId), programId: idOf(row.scope?.programId), sectionId: idOf(row.scope?.sectionId),
  } : {
    sessionId: (sessions.find((s) => s.status === 'Active') || sessions[0] || {})._id || '', type: 'Midterm', title: '', startDate: '', endDate: '', announcementDate: '', shift: 'All', description: '', instructions: '',
    level: 'university', facultyId: '', departmentId: '', programId: '', sectionId: '',
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pickOf = { faculty: ['facultyId', 'faculties'], department: ['departmentId', 'departments'], program: ['programId', 'programs'], class: ['sectionId', 'sections'] }[form.level];

  async function save(e) {
    e.preventDefault(); setSaving(true); setErr('');
    try {
      const { level, facultyId, departmentId, programId, sectionId, ...rest } = form;
      const body = { ...rest, title: form.title.trim() || `${form.type} exams`, scope: { level, facultyId, departmentId, programId, sectionId } };
      if (row) await es.updateSchedule(row._id, body); else await es.createSchedule(body);
      onSaved(row ? 'Schedule updated' : 'Schedule created as a draft — publish it when it is ready');
    } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title={row ? 'Edit exam schedule' : 'New exam schedule'} onClose={onClose} wide>
      <form onSubmit={save}>
        <ErrorState message={err} />
        <FormGrid>
          <Field label="Term" required>
            <select className="feham-field" value={form.sessionId} onChange={set('sessionId')} required>{sessions.map((s) => <option key={s._id} value={s._id}>{s.name} ({s.status})</option>)}</select>
          </Field>
          <Field label="Exam type" required>
            <select className="feham-field" value={form.type} onChange={set('type')}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Title" className="afac-modal-span"><input className="feham-field" value={form.title} onChange={set('title')} placeholder={`${form.type} exams`} maxLength={150} /></Field>
          <Field label="Starts" required><input className="feham-field" type="date" value={form.startDate} onChange={set('startDate')} required /></Field>
          <Field label="Ends" required><input className="feham-field" type="date" value={form.endDate} onChange={set('endDate')} required /></Field>
          <Field label="Announce on (optional)"><input className="feham-field" type="date" value={form.announcementDate} onChange={set('announcementDate')} /></Field>
          <Field label="Classes">
            <select className="feham-field" value={form.shift} onChange={set('shift')}><option value="All">Regular and Weekend</option><option value="Regular">Regular only</option><option value="Weekend">Weekend only</option></select>
          </Field>
          <Field label="Who is it for?">
            <select className="feham-field" value={form.level} onChange={set('level')}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </Field>
          {pickOf && (
            <Field label={LEVELS.find(([v]) => v === form.level)[1]} required>
              <select className="feham-field" value={form[pickOf[0]]} onChange={set(pickOf[0])} required>
                <option value="">Choose…</option>
                {(lookups[pickOf[1]] || []).map((x) => <option key={x._id} value={x._id}>{x.code ? `${x.code} · ` : ''}{x.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Description" className="afac-modal-span"><input className="feham-field" value={form.description} onChange={set('description')} maxLength={1000} /></Field>
          <Field label="Instructions for students and teachers" className="afac-modal-span"><textarea className="feham-field" rows={3} value={form.instructions} onChange={set('instructions')} maxLength={2000} /></Field>
        </FormGrid>
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

/** Examination office: exam periods per term, type, shift and audience. Published ones are visible to those they apply to. */
export default function ExamSchedulesTab({ can, flash }) {
  const [items, setItems] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [lookups, setLookups] = useState({});
  const [filter, setFilter] = useState({ sessionId: '', type: '' });
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const manage = can('exam.schedule.manage');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { setItems((await es.listSchedules(filter)).items); } catch (e) { setErr(friendlyError(e)); } finally { setLoading(false); }
  }, [filter]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    academic.listSessions().then((r) => setSessions(r.items || [])).catch(() => {});
    if (manage) {
      Promise.allSettled([academic.listFaculties(), academic.listDepartments(), academic.listPrograms(), academic.listSections()]).then(([f, d, p, s]) => setLookups({
        faculties: f.value?.items || [], departments: d.value?.items || [], programs: p.value?.items || [], sections: s.value?.items || [],
      }));
    }
  }, [manage]);

  const act = async (fn, ok) => { try { await fn(); flash(ok); load(); } catch (e) { flash(friendlyError(e)); } };
  return (
    <>
      <div className="m-filters flex flex-wrap items-end gap-2 mb-3">
        <select className="feham-field" style={{ maxWidth: 220 }} value={filter.sessionId} onChange={(e) => setFilter({ ...filter, sessionId: e.target.value })}>
          <option value="">All terms</option>{sessions.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
        </select>
        <select className="feham-field" style={{ maxWidth: 180 }} value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })}>
          <option value="">All types</option>{TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        {manage && <div className="ml-auto"><PrimaryAdd label="New schedule" onClick={() => setEditing('new')} /></div>}
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={loading}
        rows={items}
        empty={<p className="tdash-muted text-sm text-center py-8">No exam schedules yet. Create one per term (university-wide, or for a faculty, department, program or class).</p>}
        columns={[
          { key: 't', label: 'Schedule', render: (s) => (<><strong>{s.title}</strong><div className="tdash-muted text-xs">{s.type} · {s.sessionId?.name}</div></>) },
          { key: 'd', label: 'Dates', render: (s) => `${day(s.startDate)} → ${day(s.endDate)}` },
          { key: 'w', label: 'For', render: (s) => (<>{scopeText(s)}<div className="tdash-muted text-xs">{s.shift === 'All' ? 'Regular and Weekend' : `${s.shift} classes`}</div></>) },
          { key: 's', label: 'Status', render: (s) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${PHASE_STYLE[s.phase] || ''}`}>{s.phase}</span> },
          ...(manage ? [{ key: 'a', label: 'Actions', render: (s) => (
            <RowActions>
              {!['Cancelled', 'Completed'].includes(s.phase) && <button type="button" className="afac-view" onClick={() => setEditing(s)}>Edit</button>}
              {s.status === 'Draft' && <button type="button" className="tdash-btn-ghost" onClick={() => act(() => es.publishSchedule(s._id), 'Published — the people it applies to were notified')}>Publish</button>}
              {s.status === 'Published' && !['Completed'].includes(s.phase) && <button type="button" className="tdash-btn-ghost" onClick={() => { const r = window.prompt('Reason for cancelling (optional)', ''); if (r !== null) act(() => es.cancelSchedule(s._id, r), 'Cancelled'); }}>Cancel</button>}
              {s.status === 'Draft' && !s.publishedAt && <button type="button" className="tdash-btn-ghost" onClick={() => { if (window.confirm('Delete this draft?')) act(() => es.deleteSchedule(s._id), 'Deleted'); }}>Delete</button>}
            </RowActions>
          ) }] : []),
        ]}
      />
      {editing && <ScheduleForm row={editing === 'new' ? null : editing} sessions={sessions} lookups={lookups} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); flash(m); load(); }} />}
    </>
  );
}
