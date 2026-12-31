import { useCallback, useEffect, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable,
  Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, labelOf, selectValue,
  ErrorState,
  StructureFilters,
} from '../../components/admin/AcademicUI';
import { useCrudList } from '../../hooks/useCrudList';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../lib/academicStore';

/** The search text the page opens with: ?q=… in the address (used by the search box in the top bar). */
const startSearch = () => new URLSearchParams(window.location.search).get('q') || '';

/* ───── Faculties ───── */
export function AdminFacultiesManagePage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const [search, setSearch] = useState(startSearch);
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', code: '', description: '', deanName: '', status: 'Active' });
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState(null);

  const loader = useCallback(
    () => api.listFaculties({ search, status }),
    [search, status],
  );
  const { items, loading, error, load } = useCrudList(loader);

  function openCreate() {
    setEditing('new');
    setForm({ name: '', code: '', description: '', deanName: '', status: 'Active' });
  }
  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      description: row.description || '',
      deanName: row.deanName || '',
      status: row.status || 'Active',
    });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing === 'new') {
        await api.createFaculty(form);
        flash('Faculty created');
      } else {
        await api.updateFaculty(editing._id, form);
        flash('Faculty updated');
      }
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete ${row.name}? Faculty members with linked departments will be archived instead.`)) return;
    try {
      const res = await api.deleteFaculty(row._id);
      flash(res.archived ? res.message : 'Faculty deleted');
      load();
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Faculties"
        subtitle="University organizational faculties (Computing, Engineering, Business…)."
        actions={can('admin.faculties.create') ? <PrimaryAdd label="Add Faculty" onClick={openCreate} /> : null}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search faculties…"
        filters={(
          <select className="feham-field" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option>Active</option>
            <option>Inactive</option>
            <option>Archived</option>
          </select>
        )}
      />
      <DataTable
        loading={loading}
        rows={items}
        filtered={!!(search || status)}
        columns={[
          { key: 'facultyId', label: 'Faculty ID', render: (r) => <strong>{r.facultyId}</strong> },
          { key: 'name', label: 'Name' },
          { key: 'code', label: 'Code' },
          { key: 'deanName', label: 'Dean', render: (r) => r.deanName || '—' },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'actions',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" aria-label={`View faculty ${r.name}`} onClick={() => setViewing(r)}>View</button>
                {can('admin.faculties.edit') && <button type="button" className="tdash-btn-ghost" aria-label={`Edit faculty ${r.name}`} onClick={() => openEdit(r)}>Edit</button>}
                {can('admin.faculties.delete') && <button type="button" className="tdash-btn-ghost" aria-label={`Delete faculty ${r.name}`} onClick={() => remove(r)}>Delete</button>}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add Faculty' : 'Edit Faculty'} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Faculty name" required>
                <input className="feham-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="Faculty code" required>
                <input className="feham-field" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
              </Field>
              <Field label="Dean name">
                <input className="feham-field" value={form.deanName} onChange={(e) => setForm({ ...form, deanName: e.target.value })} />
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Archived</option>
                </select>
              </Field>
              <Field label="Description" className="afac-modal-span">
                <textarea className="feham-field" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} submitLabel={editing === 'new' ? 'Create' : 'Save'} />
          </form>
        </Modal>
      )}
      {viewing && <StructureDetail kind="faculty" row={viewing} onClose={() => setViewing(null)} />}
    </AcademicShell>
  );
}

/* ───── Departments ───── */
export function AdminDepartmentsPage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const [search, setSearch] = useState(startSearch);
  const [facultyFilter, setFacultyFilter] = useState('');
  const [lookups, setLookups] = useState({ faculties: [], teachers: [] });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '', code: '', facultyId: '', description: '', coordinatorId: '', status: 'Active',
  });
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState(null);

  useEffect(() => {
    api.fetchLookups().then(setLookups).catch(() => {});
  }, []);

  const loader = useCallback(
    () => api.listDepartments({ search, facultyId: facultyFilter }),
    [search, facultyFilter],
  );
  const { items, loading, error, load } = useCrudList(loader);

  function openCreate() {
    setEditing('new');
    setForm({
      name: '', code: '', facultyId: lookups.faculties[0]?._id || '', description: '', coordinatorId: '', status: 'Active',
    });
  }
  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      facultyId: selectValue(row.facultyId),
      description: row.description || '',
      coordinatorId: selectValue(row.coordinatorId),
      status: row.status || 'Active',
    });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form, coordinatorId: form.coordinatorId || null };
      if (editing === 'new') await api.createDepartment(payload);
      else await api.updateDepartment(editing._id, payload);
      flash(editing === 'new' ? 'Department created' : 'Department updated');
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete ${row.name}? Departments with linked programs will be archived instead.`)) return;
    try {
      const res = await api.deleteDepartment(row._id);
      flash(res.archived ? res.message : 'Department deleted');
      load();
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Departments"
        subtitle="Assign departments under university faculties and optional coordinators."
        actions={can('admin.departments.create') ? <PrimaryAdd label="Add Department" onClick={openCreate} /> : null}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={setSearch}
        filters={(
          <select className="feham-field" value={facultyFilter} onChange={(e) => setFacultyFilter(e.target.value)}>
            <option value="">All faculties</option>
            {lookups.faculties.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
          </select>
        )}
      />
      <DataTable
        loading={loading}
        rows={items}
        filtered={!!(search || facultyFilter)}
        columns={[
          { key: 'departmentId', label: 'ID', render: (r) => <strong>{r.departmentId}</strong> },
          { key: 'name', label: 'Department' },
          { key: 'code', label: 'Code' },
          { key: 'faculty', label: 'Faculty', render: (r) => labelOf(r.facultyId) },
          { key: 'coord', label: 'Coordinator', render: (r) => labelOf(r.coordinatorId) },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'actions',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" aria-label={`View department ${r.name}`} onClick={() => setViewing(r)}>View</button>
                {can('admin.departments.edit') && <button type="button" className="tdash-btn-ghost" aria-label={`Edit department ${r.name}`} onClick={() => openEdit(r)}>Edit</button>}
                {can('admin.departments.delete') && <button type="button" className="tdash-btn-ghost" aria-label={`Delete department ${r.name}`} onClick={() => remove(r)}>Delete</button>}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add Department' : 'Edit Department'} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Name" required>
                <input className="feham-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="Code" required>
                <input className="feham-field" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
              </Field>
              <Field label="Faculty" required>
                <select className="feham-field" value={form.facultyId} onChange={(e) => setForm({ ...form, facultyId: e.target.value })} required>
                  <option value="">Select faculty</option>
                  {lookups.faculties.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
                </select>
              </Field>
              <Field label="Coordinator">
                <select className="feham-field" value={form.coordinatorId} onChange={(e) => setForm({ ...form, coordinatorId: e.target.value })}>
                  <option value="">None</option>
                  {lookups.teachers.map((t) => <option key={t._id} value={t._id}>{t.name} ({t.email})</option>)}
                </select>
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Archived</option>
                </select>
              </Field>
              <Field label="Description" className="afac-modal-span">
                <textarea className="feham-field" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
      {viewing && <StructureDetail kind="department" row={viewing} onClose={() => setViewing(null)} />}
    </AcademicShell>
  );
}

/* ───── Degree Programs ───── */
export function AdminProgramsManagePage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const [search, setSearch] = useState(startSearch);
  const [where, setWhere] = useState({ facultyId: '', departmentId: '' });
  const [lookups, setLookups] = useState({ departments: [] });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '', code: '', departmentId: '', degreeLevel: 'BS', durationYears: 4, totalSemesters: 8, description: '', status: 'Active',
  });
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState(null);

  useEffect(() => {
    api.fetchLookups().then(setLookups).catch(() => {});
  }, []);

  const loader = useCallback(
    () => api.listPrograms({ search: search.trim(), facultyId: where.facultyId, departmentId: where.departmentId }),
    [search, where],
  );
  const { items, loading, error, load } = useCrudList(loader);

  function openCreate() {
    setEditing('new');
    setForm({
      name: '', code: '', departmentId: lookups.departments[0]?._id || '', degreeLevel: 'BS',
      durationYears: 4, totalSemesters: 8, description: '', status: 'Active',
    });
  }
  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      departmentId: selectValue(row.departmentId),
      degreeLevel: row.degreeLevel || 'BS',
      durationYears: row.durationYears || 4,
      totalSemesters: row.totalSemesters || 8,
      description: row.description || '',
      status: row.status || 'Active',
    });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing === 'new') await api.createProgram(form);
      else await api.updateProgram(editing._id, form);
      flash(editing === 'new' ? 'Program created' : 'Program updated');
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete or archive ${row.name}?`)) return;
    try {
      const res = await api.deleteProgram(row._id);
      flash(res.archived ? res.message : 'Program deleted');
      load();
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Degree Programs"
        subtitle="BS / MS / PhD programs linked to departments."
        actions={can('admin.programs.create') ? <PrimaryAdd label="Add Program" onClick={openCreate} /> : null}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={setSearch}
        filters={(
          <StructureFilters lookups={lookups} value={where} onChange={setWhere} levels={['faculty', 'department']} />
        )}
      />
      <DataTable
        loading={loading}
        rows={items}
        filtered={!!(search.trim() || where.facultyId || where.departmentId)}
        columns={[
          { key: 'programId', label: 'ID', render: (r) => <strong>{r.programId}</strong> },
          { key: 'name', label: 'Program' },
          { key: 'code', label: 'Code' },
          { key: 'level', label: 'Level', render: (r) => r.degreeLevel },
          { key: 'dept', label: 'Department', render: (r) => labelOf(r.departmentId) },
          { key: 'sem', label: 'Semesters', render: (r) => r.totalSemesters },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'actions',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" aria-label={`View program ${r.name}`} onClick={() => setViewing(r)}>View</button>
                {can('admin.programs.edit') && <button type="button" className="tdash-btn-ghost" aria-label={`Edit program ${r.name}`} onClick={() => openEdit(r)}>Edit</button>}
                {can('admin.programs.delete') && <button type="button" className="tdash-btn-ghost" aria-label={`Delete program ${r.name}`} onClick={() => remove(r)}>Delete</button>}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add Degree Program' : 'Edit Degree Program'} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Program name" required>
                <input className="feham-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="Program code" required>
                <input className="feham-field" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
              </Field>
              <Field label="Department" required>
                <select className="feham-field" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required>
                  <option value="">Select</option>
                  {lookups.departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                </select>
              </Field>
              <Field label="Degree level">
                <select className="feham-field" value={form.degreeLevel} onChange={(e) => setForm({ ...form, degreeLevel: e.target.value })}>
                  <option>BS</option>
                  <option>MS</option>
                  <option>PhD</option>
                  <option>Associate</option>
                  <option>Diploma</option>
                  <option>Other</option>
                </select>
              </Field>
              <Field label="Duration (years)">
                <input className="feham-field" type="number" min="1" value={form.durationYears} onChange={(e) => setForm({ ...form, durationYears: e.target.value })} />
              </Field>
              <Field label="Total semesters">
                <input className="feham-field" type="number" min="1" value={form.totalSemesters} onChange={(e) => setForm({ ...form, totalSemesters: e.target.value })} />
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Archived</option>
                </select>
              </Field>
              <Field label="Description" className="afac-modal-span">
                <textarea className="feham-field" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
      {viewing && <StructureDetail kind="program" row={viewing} onClose={() => setViewing(null)} />}
    </AcademicShell>
  );
}

/* ───── Details (read) for a faculty, department or program ───── */
function StructureDetail({ kind, row, onClose }) {
  const [look, setLook] = useState(null);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.fetchLookups().then(setLook).catch((e) => setError(e.message));
    if (kind === 'program') api.getCurriculum(row._id).then(setPlan).catch((e) => setError(e.message));
  }, [kind, row._id]);

  const id = (v) => String(selectValue(v) || '');
  const depts = (look?.departments || []).filter((d) => kind !== 'faculty' || id(d.facultyId) === String(row._id));
  const deptIds = new Set(kind === 'department' ? [String(row._id)] : depts.map((d) => String(d._id)));
  const programs = (look?.programs || []).filter((p) => deptIds.has(id(p.departmentId)));
  const courses = (look?.courses || []).filter((c) => deptIds.has(id(c.departmentId)));
  const info = {
    faculty: [['Faculty ID', row.facultyId], ['Code', row.code], ['Dean', row.deanName || '—'], ['Status', row.status]],
    department: [['Department ID', row.departmentId], ['Code', row.code], ['Faculty', labelOf(row.facultyId)], ['Coordinator', labelOf(row.coordinatorId)], ['Status', row.status]],
    program: [['Program ID', row.programId], ['Code', row.code], ['Department', labelOf(row.departmentId)], ['Level', row.degreeLevel], ['Semesters', row.totalSemesters], ['Status', row.status]],
  }[kind];

  return (
    <Modal title={row.name} subtitle={row.description || undefined} onClose={onClose} wide>
      <dl className="struct-facts">
        {info.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
        {kind !== 'program' && look && (
          <>
            {kind === 'faculty' && <div><dt>Departments</dt><dd>{depts.length}</dd></div>}
            <div><dt>Degree programs</dt><dd>{programs.length}</dd></div>
            <div><dt>Catalog courses</dt><dd>{courses.length}</dd></div>
          </>
        )}
        {kind === 'program' && plan && <div><dt>Total credit hours</dt><dd>{plan.totalCredits}</dd></div>}
      </dl>
      {error && <ErrorState message={error} />}
      {!look && !error && <p className="text-sm text-gray-500">Loading…</p>}

      {look && kind === 'faculty' && (
        <section className="struct-block">
          <h3>Departments</h3>
          {depts.length === 0 ? <p className="text-sm text-gray-500">No departments yet.</p> : (
            <ul className="struct-list">
              {depts.map((d) => {
                const progs = programs.filter((p) => id(p.departmentId) === String(d._id));
                return <li key={d._id}><strong>{d.name}</strong> <span>{d.code}</span><em>{progs.map((p) => p.code || p.name).join(', ') || 'No programs'}</em></li>;
              })}
            </ul>
          )}
        </section>
      )}
      {look && kind === 'department' && (
        <>
          <section className="struct-block">
            <h3>Degree programs</h3>
            {programs.length === 0 ? <p className="text-sm text-gray-500">No programs yet.</p> : (
              <ul className="struct-list">{programs.map((p) => <li key={p._id}><strong>{p.code}</strong> <span>{p.name}</span></li>)}</ul>
            )}
          </section>
          <section className="struct-block">
            <h3>Courses owned ({courses.length})</h3>
            <ul className="struct-chips">{courses.map((c) => <li key={c._id} title={c.title}>{c.code} · {c.title}</li>)}</ul>
          </section>
        </>
      )}
      {kind === 'program' && plan && (
        <section className="struct-block">
          <h3>Curriculum</h3>
          <div className="struct-sems">
            {plan.semesters.map((s) => (
              <div key={s.number} className="struct-sem">
                <h4>Semester {s.number} <span>{s.credits} CH</span></h4>
                {s.courses.length === 0 ? <p className="text-xs text-gray-500">No courses</p> : (
                  <ul>{s.courses.map((c) => <li key={c._id}><b>{c.course.code}</b> {c.course.title} <span>{c.course.creditHours}</span></li>)}</ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </Modal>
  );
}
