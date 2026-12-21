import { useCallback, useEffect, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable,
  Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, labelOf, selectValue,
  ErrorState,
} from '../../components/admin/AcademicUI';
import * as api from '../../lib/academicStore';
import { useAuth } from '../../context/AuthContext';

function useCrudList(loader) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return loader()
      .then((d) => setItems(d.items || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [loader]);
  useEffect(() => { load(); }, [load]);
  return { items, loading, error, load };
}

/** Holidays / prep days <-> "YYYY-MM-DD Name" lines. */
function daysText(list) {
  return (list || []).map((h) => `${dateInput(h.date)} ${h.name || ''}`.trim()).join('\n');
}
function parseDays(text) {
  return String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [date, ...name] = line.split(/\s+/);
    return { date, name: name.join(' ') || undefined };
  }).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date));
}

function dateInput(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

/* Sessions + Semesters combined page */
export function AdminSessionsManagePage() {
  const { toast, flash } = useFlash();
  const [tab, setTab] = useState('sessions');
  const [lookups, setLookups] = useState({ sessions: [] });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);

  const sessionLoader = useCallback(() => api.listSessions(), []);
  const semesterLoader = useCallback(() => api.listSemesters(), []);
  const sessions = useCrudList(sessionLoader);
  const semesters = useCrudList(semesterLoader);

  useEffect(() => {
    api.fetchLookups().then(setLookups).catch(() => {});
  }, []);

  function openSession(row) {
    setEditing(row ? { type: 'session', row } : { type: 'session', row: 'new' });
    setForm(row && row !== 'new'
      ? { name: row.name, startDate: dateInput(row.startDate), endDate: dateInput(row.endDate), status: row.status }
      : { name: '', startDate: '', endDate: '', status: 'Upcoming' });
  }
  function openSemester(row) {
    setEditing(row ? { type: 'semester', row } : { type: 'semester', row: 'new' });
    setForm(row && row !== 'new'
      ? {
        name: row.name,
        sessionId: selectValue(row.sessionId),
        semesterNumber: row.semesterNumber || 1,
        startDate: dateInput(row.startDate),
        endDate: dateInput(row.endDate),
        registrationStart: dateInput(row.registrationStart),
        registrationEnd: dateInput(row.registrationEnd),
        totalWeeks: row.totalWeeks || 14,
        midtermEndWeek: row.midtermEndWeek || 7,
        midtermExamStart: dateInput(row.midtermExamStart),
        midtermExamEnd: dateInput(row.midtermExamEnd),
        finalExamStart: dateInput(row.finalExamStart),
        finalExamEnd: dateInput(row.finalExamEnd),
        holidaysText: daysText(row.holidays),
        prepText: daysText(row.prepDays),
        status: row.status,
      }
      : {
        name: '',
        sessionId: lookups.sessions[0]?._id || '',
        semesterNumber: 1,
        startDate: '',
        endDate: '',
        registrationStart: '',
        registrationEnd: '',
        totalWeeks: 14,
        midtermEndWeek: 7,
        holidaysText: '',
        prepText: '',
        status: 'Upcoming',
      });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing.type === 'session') {
        if (editing.row === 'new') await api.createSession(form);
        else await api.updateSession(editing.row._id, form);
        sessions.load();
      } else {
        const { holidaysText, prepText, ...rest } = form;
        const body = { ...rest, holidays: parseDays(holidaysText), prepDays: parseDays(prepText) };
        if (editing.row === 'new') await api.createSemester(body);
        else await api.updateSemester(editing.row._id, body);
        semesters.load();
      }
      flash('Saved');
      setEditing(null);
      api.fetchLookups().then(setLookups).catch(() => {});
    } catch (err) {
      flash(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Academic Sessions & Semesters"
        subtitle="Define academic years and term calendars."
        actions={(
          <PrimaryAdd
            label={tab === 'sessions' ? 'Add Session' : 'Add Semester'}
            onClick={() => (tab === 'sessions' ? openSession() : openSemester())}
          />
        )}
      />
      <Toast message={toast} />
      <div className="afac-tabs mb-3">
        <button type="button" className={`afac-tab ${tab === 'sessions' ? 'is-active' : ''}`} onClick={() => setTab('sessions')}>Sessions</button>
        <button type="button" className={`afac-tab ${tab === 'semesters' ? 'is-active' : ''}`} onClick={() => setTab('semesters')}>Semesters</button>
      </div>
      {tab === 'sessions' && (
        <>
          {sessions.error && <ErrorState message={sessions.error} onRetry={sessions.load} />}
          <DataTable
            loading={sessions.loading}
            rows={sessions.items}
            columns={[
              { key: 'sessionId', label: 'ID', render: (r) => <strong>{r.sessionId}</strong> },
              { key: 'name', label: 'Session' },
              { key: 'start', label: 'Start', render: (r) => dateInput(r.startDate) },
              { key: 'end', label: 'End', render: (r) => dateInput(r.endDate) },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
              {
                key: 'a',
                label: 'Actions',
                render: (r) => (
                  <RowActions>
                    <button type="button" className="afac-view" onClick={() => openSession(r)}>Edit</button>
                    <button
                      type="button"
                      className="tdash-btn-ghost"
                      onClick={async () => {
                        if (!window.confirm('Delete or archive this session?')) return;
                        const res = await api.deleteSession(r._id);
                        flash(res.archived ? res.message : 'Deleted');
                        sessions.load();
                      }}
                    >
                      Delete
                    </button>
                  </RowActions>
                ),
              },
            ]}
          />
        </>
      )}
      {tab === 'semesters' && (
        <>
          {semesters.error && <ErrorState message={semesters.error} onRetry={semesters.load} />}
          <DataTable
            loading={semesters.loading}
            rows={semesters.items}
            columns={[
              { key: 'semesterId', label: 'ID', render: (r) => <strong>{r.semesterId}</strong> },
              { key: 'name', label: 'Semester' },
              { key: 'session', label: 'Session', render: (r) => labelOf(r.sessionId) },
              { key: 'num', label: '#', render: (r) => r.semesterNumber },
              { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
              {
                key: 'a',
                label: 'Actions',
                render: (r) => (
                  <RowActions>
                    <button type="button" className="afac-view" onClick={() => openSemester(r)}>Edit</button>
                    <button
                      type="button"
                      className="tdash-btn-ghost"
                      onClick={async () => {
                        if (!window.confirm('Delete or archive this semester?')) return;
                        const res = await api.deleteSemester(r._id);
                        flash(res.archived ? res.message : 'Deleted');
                        semesters.load();
                      }}
                    >
                      Delete
                    </button>
                  </RowActions>
                ),
              },
            ]}
          />
        </>
      )}
      {editing && (
        <Modal title={editing.row === 'new' ? `Add ${editing.type}` : `Edit ${editing.type}`} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Name" required>
                <input className="feham-field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              {editing.type === 'semester' && (
                <>
                  <Field label="Academic session" required>
                    <select className="feham-field" value={form.sessionId || ''} onChange={(e) => setForm({ ...form, sessionId: e.target.value })} required>
                      <option value="">Select</option>
                      {(lookups.sessions || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                      {sessions.items.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Semester number">
                    <input className="feham-field" type="number" min="1" value={form.semesterNumber || 1} onChange={(e) => setForm({ ...form, semesterNumber: e.target.value })} />
                  </Field>
                  <Field label="Registration start">
                    <input className="feham-field" type="date" value={form.registrationStart || ''} onChange={(e) => setForm({ ...form, registrationStart: e.target.value })} />
                  </Field>
                  <Field label="Registration end">
                    <input className="feham-field" type="date" value={form.registrationEnd || ''} onChange={(e) => setForm({ ...form, registrationEnd: e.target.value })} />
                  </Field>
                  <Field label="Academic weeks (default 14)">
                    <input className="feham-field" type="number" min="1" max="30" value={form.totalWeeks || 14} onChange={(e) => setForm({ ...form, totalWeeks: e.target.value })} />
                  </Field>
                  <Field label="Midterm period ends after week">
                    <input className="feham-field" type="number" min="1" max="29" value={form.midtermEndWeek || 7} onChange={(e) => setForm({ ...form, midtermEndWeek: e.target.value })} />
                  </Field>
                  <Field label="Midterm exams from">
                    <input className="feham-field" type="date" value={form.midtermExamStart || ''} onChange={(e) => setForm({ ...form, midtermExamStart: e.target.value })} />
                  </Field>
                  <Field label="Midterm exams to">
                    <input className="feham-field" type="date" value={form.midtermExamEnd || ''} onChange={(e) => setForm({ ...form, midtermExamEnd: e.target.value })} />
                  </Field>
                  <Field label="Final exams from">
                    <input className="feham-field" type="date" value={form.finalExamStart || ''} onChange={(e) => setForm({ ...form, finalExamStart: e.target.value })} />
                  </Field>
                  <Field label="Final exams to">
                    <input className="feham-field" type="date" value={form.finalExamEnd || ''} onChange={(e) => setForm({ ...form, finalExamEnd: e.target.value })} />
                  </Field>
                  <Field label="University holidays (one per line: YYYY-MM-DD Name)" className="sm:col-span-2">
                    <textarea className="feham-field" rows={3} value={form.holidaysText || ''} onChange={(e) => setForm({ ...form, holidaysText: e.target.value })} placeholder="2027-03-23 Pakistan Day" />
                  </Field>
                  <Field label="Exam preparation days (one per line: YYYY-MM-DD Name)" className="sm:col-span-2">
                    <textarea className="feham-field" rows={2} value={form.prepText || ''} onChange={(e) => setForm({ ...form, prepText: e.target.value })} placeholder="2027-02-20 Midterm preparation" />
                  </Field>
                </>
              )}
              <Field label="Start date" required>
                <input className="feham-field" type="date" value={form.startDate || ''} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
              </Field>
              <Field label="End date" required>
                <input className="feham-field" type="date" value={form.endDate || ''} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status || 'Upcoming'} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Upcoming</option>
                  <option>Active</option>
                  <option>Completed</option>
                  <option>Archived</option>
                </select>
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminSectionsPage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const [lookups, setLookups] = useState({});
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const loader = useCallback(() => api.listSections(), []);
  const { items, loading, error, load } = useCrudList(loader);

  useEffect(() => { api.fetchLookups().then(setLookups).catch(() => {}); }, []);

  function open(row) {
    setEditing(row || 'new');
    setForm(row && row !== 'new'
      ? {
        name: row.name,
        programId: selectValue(row.programId),
        sessionId: selectValue(row.sessionId),
        semesterId: selectValue(row.semesterId),
        semesterNumber: row.semesterNumber || 1,
        shift: row.shift || 'Regular',
        maxCapacity: row.maxCapacity || 25,
        status: row.status,
      }
      : {
        name: 'A',
        programId: lookups.programs?.[0]?._id || '',
        sessionId: lookups.sessions?.[0]?._id || '',
        semesterId: lookups.semesters?.[0]?._id || '',
        semesterNumber: 1,
        shift: 'Regular',
        maxCapacity: 25,
        status: 'Active',
      });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing === 'new') await api.createSection(form);
      else await api.updateSection(editing._id, form);
      flash('Section saved');
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AcademicShell>
      <PageHead title="Class Sections" subtitle="Program + semester sections (A, B, C…)." actions={<PrimaryAdd label="Add Section" onClick={() => open()} />} />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'sectionId', label: 'ID', render: (r) => <strong>{r.sectionId}</strong> },
          { key: 'name', label: 'Section' },
          { key: 'program', label: 'Program', render: (r) => labelOf(r.programId) },
          { key: 'session', label: 'Session', render: (r) => labelOf(r.sessionId) },
          { key: 'semester', label: 'Term', render: (r) => labelOf(r.semesterId) },
          { key: 'level', label: 'Program semester', render: (r) => r.semesterNumber || 1 },
          { key: 'shift', label: 'Shift', render: (r) => r.shift || 'Regular' },
          { key: 'cap', label: 'Capacity', render: (r) => r.maxCapacity },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" onClick={() => open(r)}>Edit</button>
                {can('admin.offerings.create') && (
                  <button
                    type="button"
                    className="tdash-btn-ghost"
                    title="Create this term's course offerings from the program curriculum"
                    onClick={async () => {
                      try {
                        const res = await api.offerSemester({ sectionId: r._id });
                        flash(`Semester ${res.semesterNumber}: ${res.created} offering(s) created${res.skipped ? `, ${res.skipped} already offered` : ''}`);
                      } catch (err) { flash(err.message); }
                    }}
                  >
                    Offer courses
                  </button>
                )}
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  onClick={async () => {
                    if (!window.confirm('Delete or archive section?')) return;
                    const res = await api.deleteSection(r._id);
                    flash(res.archived ? res.message : 'Deleted');
                    load();
                  }}
                >
                  Delete
                </button>
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add Section' : 'Edit Section'} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Section name" required>
                <input className="feham-field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="Max capacity">
                <input className="feham-field" type="number" min="1" value={form.maxCapacity || 25} onChange={(e) => setForm({ ...form, maxCapacity: e.target.value })} />
              </Field>
              <Field label="Degree program" required>
                <select className="feham-field" value={form.programId || ''} onChange={(e) => setForm({ ...form, programId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Academic session" required>
                <select className="feham-field" value={form.sessionId || ''} onChange={(e) => setForm({ ...form, sessionId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.sessions || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Program semester (1–8)" required>
                <input className="feham-field" type="number" min="1" max="20" value={form.semesterNumber || 1} onChange={(e) => setForm({ ...form, semesterNumber: Number(e.target.value) })} required />
              </Field>
              <Field label="Shift">
                <select className="feham-field" value={form.shift || 'Regular'} onChange={(e) => setForm({ ...form, shift: e.target.value })}>
                  <option value="Regular">Regular (Mon–Sat)</option>
                  <option value="Weekend">Weekend (Sat–Sun)</option>
                </select>
              </Field>
              <Field label="Term" required>
                <select className="feham-field" value={form.semesterId || ''} onChange={(e) => setForm({ ...form, semesterId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status || 'Active'} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Archived</option>
                </select>
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminOfferingsPage() {
  const { toast, flash } = useFlash();
  const [lookups, setLookups] = useState({});
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const loader = useCallback(() => api.listOfferings(), []);
  const { items, loading, error, load } = useCrudList(loader);
  useEffect(() => { api.fetchLookups().then(setLookups).catch(() => {}); }, []);

  function open(row) {
    setEditing(row || 'new');
    setForm(row && row !== 'new'
      ? {
        catalogCourseId: selectValue(row.catalogCourseId),
        sessionId: selectValue(row.sessionId),
        semesterId: selectValue(row.semesterId),
        programId: selectValue(row.programId),
        sectionId: selectValue(row.sectionId),
        sectionIds: (row.sectionIds?.length ? row.sectionIds : [row.sectionId]).filter(Boolean).map(selectValue),
        teacherId: selectValue(row.teacherId),
        teachingType: row.teachingType || 'Theory',
        scheduleNote: row.scheduleNote || '',
        status: row.status || 'Planned',
      }
      : {
        catalogCourseId: lookups.courses?.[0]?._id || '',
        sessionId: lookups.sessions?.[0]?._id || '',
        semesterId: lookups.semesters?.[0]?._id || '',
        programId: '',
        sectionId: '',
        sectionIds: [],
        teacherId: '',
        teachingType: 'Theory',
        scheduleNote: '',
        status: 'Planned',
      });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        programId: form.programId || null,
        // Merged class: every ticked section shares this offering; the first one is the primary section.
        sectionIds: form.sectionIds || [],
        sectionId: form.sectionIds?.[0] || null,
        teacherId: form.teacherId || null,
      };
      if (editing === 'new') await api.createOffering(payload);
      else await api.updateOffering(editing._id, payload);
      flash('Offering saved');
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Course Offerings"
        subtitle="Deliver a catalog course in a session, semester, and section."
        actions={<PrimaryAdd label="Add Offering" onClick={() => open()} />}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'offeringId', label: 'ID', render: (r) => <strong>{r.offeringId}</strong> },
          {
            key: 'course',
            label: 'Course',
            render: (r) => (r.catalogCourseId ? `${r.catalogCourseId.code} — ${r.catalogCourseId.title}` : '—'),
          },
          { key: 'sem', label: 'Semester', render: (r) => labelOf(r.semesterId) },
          {
            key: 'sec',
            label: 'Section',
            render: (r) => (r.sectionIds?.length > 1
              ? <span>{r.sectionIds.map(labelOf).join(', ')} <span className="feham-chip ml-1">merged</span></span>
              : labelOf(r.sectionId)),
          },
          { key: 'teacher', label: 'Teacher', render: (r) => labelOf(r.teacherId) },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" onClick={() => open(r)}>Edit</button>
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  onClick={async () => {
                    if (!window.confirm('Delete or archive offering?')) return;
                    const res = await api.deleteOffering(r._id);
                    flash(res.archived ? res.message : 'Deleted');
                    load();
                  }}
                >
                  Delete
                </button>
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add Course Offering' : 'Edit Offering'} onClose={() => setEditing(null)} wide>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Catalog course" required>
                <select className="feham-field" value={form.catalogCourseId || ''} onChange={(e) => setForm({ ...form, catalogCourseId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.courses || []).map((c) => <option key={c._id} value={c._id}>{c.code} — {c.title}</option>)}
                </select>
              </Field>
              <Field label="Session" required>
                <select className="feham-field" value={form.sessionId || ''} onChange={(e) => setForm({ ...form, sessionId: e.target.value })} required>
                  {(lookups.sessions || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Semester" required>
                <select className="feham-field" value={form.semesterId || ''} onChange={(e) => setForm({ ...form, semesterId: e.target.value })} required>
                  {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Program">
                <select className="feham-field" value={form.programId || ''} onChange={(e) => setForm({ ...form, programId: e.target.value })}>
                  <option value="">Optional</option>
                  {(lookups.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Sections (tick two or more for a merged class)" className="afac-modal-span">
                <div className="feham-field max-h-40 overflow-y-auto grid sm:grid-cols-2 gap-1">
                  {(lookups.sections || []).length === 0 && <span className="text-sm text-gray-500">No sections yet</span>}
                  {(lookups.sections || []).map((s) => {
                    const ticked = (form.sectionIds || []).includes(s._id);
                    return (
                      <label key={s._id} className="text-sm flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={ticked}
                          onChange={() => setForm({ ...form, sectionIds: ticked ? form.sectionIds.filter((x) => x !== s._id) : [...(form.sectionIds || []), s._id] })}
                        />
                        {s.name}
                        {ticked && form.sectionIds[0] === s._id && form.sectionIds.length > 1 && <span className="text-xs text-gray-400">(primary)</span>}
                      </label>
                    );
                  })}
                </div>
              </Field>
              <Field label="Teacher">
                <select className="feham-field" value={form.teacherId || ''} onChange={(e) => setForm({ ...form, teacherId: e.target.value })}>
                  <option value="">Assign later</option>
                  {(lookups.teachers || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
              </Field>
              <Field label="Teaching type">
                <select className="feham-field" value={form.teachingType || 'Theory'} onChange={(e) => setForm({ ...form, teachingType: e.target.value })}>
                  <option>Theory</option>
                  <option>Lab</option>
                  <option>Both</option>
                </select>
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status || 'Planned'} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Planned</option>
                  <option>Active</option>
                  <option>Completed</option>
                  <option>Cancelled</option>
                  <option>Archived</option>
                </select>
              </Field>
              <Field label="Schedule note" className="afac-modal-span">
                <input className="feham-field" value={form.scheduleNote || ''} onChange={(e) => setForm({ ...form, scheduleNote: e.target.value })} />
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminAllocationPage() {
  const { toast, flash } = useFlash();
  const [lookups, setLookups] = useState({});
  const [offerings, setOfferings] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ offeringId: '', teacherId: '', teachingType: 'Theory', scheduleNote: '' });
  const [saving, setSaving] = useState(false);
  const loader = useCallback(() => api.listAllocations(), []);
  const { items, loading, error, load } = useCrudList(loader);

  useEffect(() => {
    Promise.all([api.fetchLookups(), api.listOfferings()]).then(([l, o]) => {
      setLookups(l);
      setOfferings(o.items || []);
    }).catch(() => {});
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createAllocation(form);
      flash('Teacher allocated');
      setOpen(false);
      load();
    } catch (err) {
      flash(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Allocation History"
        subtitle="Every teacher assignment, including replaced and cancelled ones. Use Teacher Course Assignment to assign by program semester with specialties and workload."
        actions={<PrimaryAdd label="Allocate Teacher" onClick={() => setOpen(true)} />}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'allocationId', label: 'ID', render: (r) => <strong>{r.allocationId}</strong> },
          {
            key: 'course',
            label: 'Course',
            render: (r) => r.offeringId?.catalogCourseId
              ? `${r.offeringId.catalogCourseId.code} — ${r.offeringId.catalogCourseId.title}`
              : '—',
          },
          { key: 'teacher', label: 'Teacher', render: (r) => labelOf(r.teacherId) },
          { key: 'role', label: 'Role', render: (r) => r.instructorRole || 'Primary' },
          { key: 'type', label: 'Type', render: (r) => r.teachingType },
          { key: 'sem', label: 'Semester', render: (r) => labelOf(r.semesterId) },
          { key: 'sec', label: 'Section', render: (r) => labelOf(r.sectionId) },
          {
            key: 'ov',
            label: 'Workload override',
            render: (r) => (r.workloadOverride ? `${r.workloadOverride.newLoad}/${r.workloadOverride.limit} CH · ${r.workloadOverride.reason}` : '—'),
          },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  disabled={r.status !== 'Active'}
                  onClick={async () => {
                    if (!window.confirm('Cancel this allocation?')) return;
                    try {
                      await api.deleteAllocation(r._id);
                      flash('Allocation cancelled');
                      load();
                    } catch (err) {
                      flash(err.message);
                    }
                  }}
                >
                  Cancel
                </button>
              </RowActions>
            ),
          },
        ]}
      />
      {open && (
        <Modal title="Allocate Teacher" onClose={() => setOpen(false)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Course offering" required className="afac-modal-span">
                <select className="feham-field" value={form.offeringId} onChange={(e) => setForm({ ...form, offeringId: e.target.value })} required>
                  <option value="">Select</option>
                  {offerings.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.offeringId} · {o.catalogCourseId?.code} · {labelOf(o.semesterId)} · {labelOf(o.sectionId)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Teacher" required>
                <select className="feham-field" value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.teachers || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
              </Field>
              <Field label="Teaching type">
                <select className="feham-field" value={form.teachingType} onChange={(e) => setForm({ ...form, teachingType: e.target.value })}>
                  <option>Theory</option>
                  <option>Lab</option>
                  <option>Both</option>
                </select>
              </Field>
              <Field label="Schedule" className="afac-modal-span">
                <input className="feham-field" value={form.scheduleNote} onChange={(e) => setForm({ ...form, scheduleNote: e.target.value })} placeholder="Mon 10:00 Room CS-1" />
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setOpen(false)} saving={saving} submitLabel="Allocate" />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminEnrollmentPage() {
  const { toast, flash } = useFlash();
  const [lookups, setLookups] = useState({});
  const [offerings, setOfferings] = useState([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ studentId: '', offeringId: '' });
  const [saving, setSaving] = useState(false);
  const loader = useCallback(() => api.listEnrollments({ search }), [search]);
  const { items, loading, error, load } = useCrudList(loader);

  useEffect(() => {
    Promise.all([api.fetchLookups(), api.listOfferings()]).then(([l, o]) => {
      setLookups(l);
      setOfferings(o.items || []);
    }).catch(() => {});
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createEnrollment({ ...form, sectionId: form.sectionId || undefined });
      flash('Student enrolled');
      setOpen(false);
      load();
    } catch (err) {
      flash(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AcademicShell>
      <PageHead title="Course Enrollment" subtitle="Enroll students into course offerings." actions={<PrimaryAdd label="Enroll Student" onClick={() => setOpen(true)} />} />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar search={search} setSearch={setSearch} searchPlaceholder="Search student name or email…" />
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'enrollmentId', label: 'ID', render: (r) => <strong>{r.enrollmentId}</strong> },
          { key: 'student', label: 'Student', render: (r) => r.studentId ? `${r.studentId.name} (${r.studentId.email})` : '—' },
          {
            key: 'course',
            label: 'Course',
            render: (r) => r.offeringId?.catalogCourseId
              ? `${r.offeringId.catalogCourseId.code} — ${r.offeringId.catalogCourseId.title}`
              : '—',
          },
          { key: 'sem', label: 'Semester', render: (r) => labelOf(r.semesterId) },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => r.status === 'Enrolled' ? (
              <RowActions>
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  onClick={async () => {
                    if (!window.confirm('Drop this enrollment?')) return;
                    await api.dropEnrollment(r._id);
                    flash('Enrollment dropped');
                    load();
                  }}
                >
                  Drop
                </button>
              </RowActions>
            ) : '—',
          },
        ]}
      />
      {open && (
        <Modal title="Enroll Student" onClose={() => setOpen(false)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Student" required className="afac-modal-span">
                <select className="feham-field" value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.students || []).map((s) => <option key={s._id} value={s._id}>{s.name} — {s.email}</option>)}
                </select>
              </Field>
              <Field label="Course offering" required className="afac-modal-span">
                <select className="feham-field" value={form.offeringId} onChange={(e) => setForm({ ...form, offeringId: e.target.value, sectionId: '' })} required>
                  <option value="">Select</option>
                  {offerings.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.catalogCourseId?.code} · {labelOf(o.semesterId)} · {o.sectionIds?.length > 1 ? `${o.sectionIds.map(labelOf).join(' + ')} (merged)` : labelOf(o.sectionId)}
                    </option>
                  ))}
                </select>
              </Field>
              {(() => {
                const chosen = offerings.find((o) => o._id === form.offeringId);
                if (!chosen || !(chosen.sectionIds?.length > 1)) return null;
                return (
                  <Field label="Student's section (merged class)" className="afac-modal-span">
                    <select className="feham-field" value={form.sectionId || ''} onChange={(e) => setForm({ ...form, sectionId: e.target.value })}>
                      <option value="">Primary section ({labelOf(chosen.sectionId)})</option>
                      {chosen.sectionIds.map((sec) => <option key={sec._id} value={sec._id}>{sec.name}</option>)}
                    </select>
                  </Field>
                );
              })()}
            </FormGrid>
            <FormActions onCancel={() => setOpen(false)} saving={saving} submitLabel="Enroll" />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}
