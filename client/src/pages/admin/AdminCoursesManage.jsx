import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable,
  Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, labelOf, selectValue,
  ErrorState, LoadingState, StructureFilters, Pager,
} from '../../components/admin/AcademicUI';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../lib/academicStore';
import SyllabusEditor from '../../components/admin/SyllabusEditor';

const emptyCourse = () => ({
  code: '',
  title: '',
  shortName: '',
  description: '',
  category: 'General',
  level: 'Undergraduate',
  courseType: 'Core',
  facultyId: '',
  departmentId: '',
  programIds: [],
  recommendedSemester: 1,
  creditHours: 3,
  theoryCreditHours: 3,
  labCreditHours: 0,
  durationWeeks: 14,
  prerequisites: [],
  learningOutcomes: [''],
  objectives: '',
  recommendedBooks: '',
  referenceMaterials: '',
  status: 'Active',
});

function CourseForm({ form, setForm, lookups, onSubmit, onCancel, saving, submitLabel }) {
  const depts = useMemo(
    () => (lookups.departments || []).filter((d) => !form.facultyId || String(d.facultyId) === String(form.facultyId)),
    [lookups.departments, form.facultyId],
  );
  const programs = useMemo(
    () => (lookups.programs || []).filter((p) => !form.departmentId || String(p.departmentId) === String(form.departmentId)),
    [lookups.programs, form.departmentId],
  );

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  return (
    <form onSubmit={onSubmit}>
      <fieldset className="afac-modal-fieldset">
        <legend>Basic information</legend>
        <FormGrid>
          <Field label="Course code" required>
            <input className="feham-field" value={form.code} onChange={(e) => set('code', e.target.value)} required placeholder="CS-101" />
          </Field>
          <Field label="Course title" required>
            <input className="feham-field" value={form.title} onChange={(e) => set('title', e.target.value)} required />
          </Field>
          <Field label="Short name">
            <input className="feham-field" value={form.shortName} onChange={(e) => set('shortName', e.target.value)} />
          </Field>
          <Field label="Category">
            <input className="feham-field" value={form.category} onChange={(e) => set('category', e.target.value)} />
          </Field>
          <Field label="Level">
            <select className="feham-field" value={form.level} onChange={(e) => set('level', e.target.value)}>
              <option>Undergraduate</option>
              <option>Graduate</option>
              <option>Doctoral</option>
              <option>Other</option>
            </select>
          </Field>
          <Field label="Course type">
            <select className="feham-field" value={form.courseType} onChange={(e) => set('courseType', e.target.value)}>
              <option>Core</option>
              <option>Elective</option>
              <option>General Education</option>
              <option>University Required</option>
            </select>
          </Field>
          <Field label="Description" className="afac-modal-span">
            <textarea className="feham-field" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
        </FormGrid>
      </fieldset>

      <fieldset className="afac-modal-fieldset mt-3">
        <legend>Academic information</legend>
        <FormGrid>
          <Field label="Faculty" required>
            <select className="feham-field" value={form.facultyId} onChange={(e) => setForm((f) => ({ ...f, facultyId: e.target.value, departmentId: '' }))} required>
              <option value="">Select</option>
              {(lookups.faculties || []).map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
            </select>
          </Field>
          <Field label="Department" required>
            <select className="feham-field" value={form.departmentId} onChange={(e) => set('departmentId', e.target.value)} required>
              <option value="">Select</option>
              {depts.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Degree programs" className="afac-modal-span">
            <select
              className="feham-field"
              multiple
              value={form.programIds}
              onChange={(e) => set('programIds', Array.from(e.target.selectedOptions).map((o) => o.value))}
              size={Math.min(5, Math.max(3, programs.length || 3))}
            >
              {programs.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
            <span className="tdash-muted text-xs">Hold Ctrl/Cmd to select multiple</span>
          </Field>
          <Field label="Recommended semester">
            <input className="feham-field" type="number" min="1" value={form.recommendedSemester} onChange={(e) => set('recommendedSemester', e.target.value)} />
          </Field>
          <Field label="Theory credit hours">
            <input className="feham-field" type="number" min="0" max="30" step="0.5" value={form.theoryCreditHours} onChange={(e) => set('theoryCreditHours', e.target.value)} />
          </Field>
          <Field label="Practical credit hours">
            <input className="feham-field" type="number" min="0" max="30" step="0.5" value={form.labCreditHours} onChange={(e) => set('labCreditHours', e.target.value)} />
          </Field>
          <Field label="Total credit hours">
            <input
              className="feham-field"
              value={(Number(form.theoryCreditHours) || 0) + (Number(form.labCreditHours) || 0)}
              readOnly
              aria-readonly="true"
              title="Theory + practical, calculated automatically"
            />
          </Field>
          <Field label="Duration (weeks)">
            <input className="feham-field" type="number" min="1" value={form.durationWeeks} onChange={(e) => set('durationWeeks', e.target.value)} />
          </Field>
          <Field label="Prerequisites" className="afac-modal-span">
            <select
              className="feham-field"
              multiple
              value={form.prerequisites}
              onChange={(e) => set('prerequisites', Array.from(e.target.selectedOptions).map((o) => o.value))}
              size={4}
            >
              {(lookups.courses || []).map((c) => <option key={c._id} value={c._id}>{c.code} — {c.title}</option>)}
            </select>
          </Field>
        </FormGrid>
      </fieldset>

      <fieldset className="afac-modal-fieldset mt-3">
        <legend>Additional information</legend>
        <FormGrid>
          <Field label="Learning outcomes (CLOs)" className="afac-modal-span">
            {(form.learningOutcomes || ['']).map((lo, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input
                  className="feham-field flex-1"
                  value={lo}
                  onChange={(e) => {
                    const next = [...form.learningOutcomes];
                    next[i] = e.target.value;
                    set('learningOutcomes', next);
                  }}
                  placeholder={`CLO ${i + 1}`}
                />
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  onClick={() => set('learningOutcomes', form.learningOutcomes.filter((_, idx) => idx !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="tdash-btn-ghost" onClick={() => set('learningOutcomes', [...(form.learningOutcomes || []), ''])}>
              + Add CLO
            </button>
          </Field>
          <Field label="Objectives" className="afac-modal-span">
            <textarea className="feham-field" rows={2} value={form.objectives} onChange={(e) => set('objectives', e.target.value)} />
          </Field>
          <Field label="Recommended books" className="afac-modal-span">
            <textarea className="feham-field" rows={2} value={form.recommendedBooks} onChange={(e) => set('recommendedBooks', e.target.value)} />
          </Field>
          <Field label="Reference materials" className="afac-modal-span">
            <textarea className="feham-field" rows={2} value={form.referenceMaterials} onChange={(e) => set('referenceMaterials', e.target.value)} />
          </Field>
          <Field label="Status">
            <select className="feham-field" value={form.status} onChange={(e) => set('status', e.target.value)}>
              <option>Active</option>
              <option>Inactive</option>
              <option>Archived</option>
            </select>
          </Field>
        </FormGrid>
      </fieldset>
      <FormActions onCancel={onCancel} saving={saving} submitLabel={submitLabel} />
    </form>
  );
}

function EmptyNote({ filtered }) {
  return (
    <div className="acad-empty-note">
      <strong>{filtered ? 'No courses match these filters' : 'No courses yet'}</strong>
      <span>{filtered ? 'Change the faculty, department, program or search to see more.' : 'Add the first course to the catalog.'}</span>
    </div>
  );
}

export function AdminCatalogCoursesPage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ facultyId: '', departmentId: '', programId: '', semester: '', archived: '' });
  const [lookups, setLookups] = useState({});
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const requestRef = useRef(0);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyCourse());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.fetchLookups().then(setLookups).catch(() => {});
  }, []);

  const PAGE_SIZE = 15;
  const load = useCallback(() => {
    // Only the newest request may fill the table: an older, slower answer (e.g. the unfiltered first page)
    // must never replace the page the admin is now looking at.
    const id = ++requestRef.current;
    setLoading(true);
    setError('');
    api.listCatalogCourses({
      search: search.trim(),
      page,
      limit: PAGE_SIZE,
      facultyId: filters.facultyId,
      departmentId: filters.departmentId,
      programId: filters.programId,
      semester: filters.semester,
      archived: filters.archived === '1' ? '1' : filters.archived === 'all' ? 'all' : undefined,
      status: filters.archived === '1' ? 'Archived' : undefined,
    })
      .then((d) => {
        if (id !== requestRef.current) return;
        const nextPages = d.pages || 1;
        // A delete or a narrower filter can leave us past the last page: step back to it.
        if (page > nextPages) { setPage(nextPages); return; }
        setItems(d.items || []);
        setPages(nextPages);
        setTotal(d.total || 0);
      })
      .catch((e) => { if (id === requestRef.current) setError(e.message); })
      .finally(() => { if (id === requestRef.current) setLoading(false); });
  }, [search, page, filters]);

  function goToPage(n) {
    setPage(n);
    document.querySelector('.hub-panel, .afac')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  useEffect(() => { load(); }, [load]);

  function openCreate() {
    setEditing('new');
    setForm({
      ...emptyCourse(),
      facultyId: lookups.faculties?.[0]?._id || '',
      departmentId: lookups.departments?.[0]?._id || '',
    });
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      ...emptyCourse(),
      ...row,
      facultyId: selectValue(row.facultyId),
      departmentId: selectValue(row.departmentId),
      programIds: (row.programIds || []).map((p) => p._id || p),
      prerequisites: (row.prerequisites || []).map((p) => p._id || p),
      learningOutcomes: row.learningOutcomes?.length ? row.learningOutcomes : [''],
    });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing === 'new') await api.createCatalogCourse(form);
      else await api.updateCatalogCourse(editing._id, form);
      flash(editing === 'new' ? 'Course created' : 'Course updated');
      setEditing(null);
      load();
      api.fetchLookups().then(setLookups).catch(() => {});
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function archive(row) {
    if (!window.confirm(`Archive ${row.code}?`)) return;
    try {
      await api.archiveCatalogCourse(row._id);
      flash('Course archived');
      load();
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  async function duplicate(row) {
    try {
      await api.duplicateCatalogCourse(row._id);
      flash('Course duplicated');
      load();
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete ${row.code}? Unsafe deletes are archived automatically.`)) return;
    try {
      const res = await api.deleteCatalogCourse(row._id);
      flash(res.archived ? res.message : 'Course deleted');
      load();
    } catch (err) {
      flash(err.message, 'error');
    }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Courses"
        subtitle="University course catalog — permanent academic courses (not semester offerings)."
        actions={(
          <>
            <Link to="/admin/courses/archived" className="tdash-btn-ghost">Archived</Link>
            {(can('admin.courses.create') || can('dept.courses.manage')) && <PrimaryAdd label="Add Course" onClick={openCreate} />}
          </>
        )}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar
        search={search}
        setSearch={(v) => { setSearch(v); setPage(1); }}
        searchPlaceholder="Search code or title…"
        filters={(
          <>
            <StructureFilters
              lookups={lookups}
              value={filters}
              onChange={(next) => { setFilters((f) => ({ ...f, ...next })); setPage(1); }}
            />
            <select className="feham-field" aria-label="Semester" value={filters.semester} onChange={(e) => { const semester = e.target.value; setFilters((f) => ({ ...f, semester })); setPage(1); }}>
              <option value="">Any semester</option>
              {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Sem {n}</option>)}
            </select>
          </>
        )}
      />
      <div className={`acad-table-wrap ${loading && items.length ? 'is-refreshing' : ''}`} aria-busy={loading}>
      <DataTable
        loading={loading && !items.length}
        rows={items}
        empty={<EmptyNote filtered={!!(search || filters.facultyId || filters.departmentId || filters.programId || filters.semester)} />}
        columns={[
          { key: 'code', label: 'Code', render: (r) => <strong>{r.code}</strong> },
          { key: 'title', label: 'Title' },
          { key: 'dept', label: 'Department', render: (r) => labelOf(r.departmentId) },
          {
            key: 'prog',
            label: 'Programs',
            render: (r) => (r.programIds || []).map((p) => p.code || p.name).join(', ') || '—',
          },
          { key: 'cr', label: 'Credit hours', render: (r) => `${r.creditHours} (${r.theoryCreditHours ?? r.creditHours}+${r.labCreditHours ?? 0})` },
          { key: 'sem', label: 'Sem', render: (r) => r.recommendedSemester },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'actions',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                <button type="button" className="afac-view" onClick={() => navigate(`/admin/courses/${r._id}`)}>View</button>
                {(can('admin.courses.edit') || can('dept.courses.manage')) && <button type="button" className="tdash-btn-ghost" onClick={() => openEdit(r)}>Edit</button>}
                {can('admin.courses.create') && <button type="button" className="tdash-btn-ghost" onClick={() => duplicate(r)}>Duplicate</button>}
                {can('admin.courses.edit') && <button type="button" className="tdash-btn-ghost" onClick={() => archive(r)}>Archive</button>}
                {can('admin.courses.delete') && <button type="button" className="tdash-btn-ghost" onClick={() => remove(r)}>Delete</button>}
              </RowActions>
            ),
          },
        ]}
      />
      </div>
      <Pager page={page} pages={pages} total={total} limit={PAGE_SIZE} onPage={goToPage} disabled={loading} />

      {editing && (
        <Modal
          wide
          title={editing === 'new' ? 'Add Course' : `Edit ${editing.code || 'Course'}`}
          onClose={() => setEditing(null)}
        >
          <CourseForm
            form={form}
            setForm={setForm}
            lookups={lookups}
            onSubmit={save}
            onCancel={() => setEditing(null)}
            saving={saving}
            submitLabel={editing === 'new' ? 'Create course' : 'Save changes'}
          />
        </Modal>
      )}
    </AcademicShell>
  );
}

export function AdminCatalogCourseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.getCatalogCourse(id)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <AcademicShell><LoadingState text="Loading course…" /></AcademicShell>;
  }
  if (error || !data?.item) {
    return (
      <AcademicShell>
        <ErrorState message={error || 'Not found'} onRetry={() => navigate('/admin/courses')} />
      </AcademicShell>
    );
  }
  const c = data.item;
  return (
    <AcademicShell>
      <PageHead
        title={`${c.code} — ${c.title}`}
        subtitle={`Course ID ${c.courseId} · ${c.courseType} · ${c.creditHours} Cr`}
        actions={(
          <>
            <Link to="/admin/courses" className="tdash-btn-ghost">Back</Link>
            <Link to="/admin/offerings" className="tdash-btn-primary">Course Offerings</Link>
          </>
        )}
      />
      <div className="tdash-card space-y-3">
        <p><strong>Faculty:</strong> {labelOf(c.facultyId)}</p>
        <p><strong>Department:</strong> {labelOf(c.departmentId)}</p>
        <p><strong>Programs:</strong> {(c.programIds || []).map((p) => p.name).join(', ') || '—'}</p>
        <p><strong>Recommended semester:</strong> {c.recommendedSemester}</p>
        <p><strong>Theory / Practical:</strong> {c.theoryCreditHours} / {c.labCreditHours} (total {c.creditHours})</p>
        <p><strong>Status:</strong> <StatusPill status={c.status} /></p>
        <p><strong>Offerings using this course:</strong> {data.offeringsCount || 0}</p>
        <p className="tdash-muted text-sm">{c.description || 'No description.'}</p>
        {(c.learningOutcomes || []).length > 0 && (
          <div>
            <h3 className="font-bold text-sm mb-1">CLOs</h3>
            <ul className="list-disc pl-5 text-sm space-y-1">
              {c.learningOutcomes.map((lo) => <li key={lo}>{lo}</li>)}
            </ul>
          </div>
        )}
        {(c.prerequisites || []).length > 0 && (
          <p><strong>Prerequisites:</strong> {c.prerequisites.map((p) => p.code).join(', ')}</p>
        )}
      </div>
      <SyllabusEditor courseId={c._id} />
    </AcademicShell>
  );
}

export function AdminArchivedCoursesPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.listCatalogCourses({ archived: '1', limit: 50 })
      .then((d) => setItems(d.items || []))
      .finally(() => setLoading(false));
  }, []);
  return (
    <AcademicShell>
      <PageHead title="Archived Courses" subtitle="Inactive catalog courses." actions={<Link to="/admin/courses" className="tdash-btn-ghost">Back to courses</Link>} />
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'code', label: 'Code' },
          { key: 'title', label: 'Title' },
          { key: 'dept', label: 'Department', render: (r) => labelOf(r.departmentId) },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
        ]}
      />
    </AcademicShell>
  );
}
