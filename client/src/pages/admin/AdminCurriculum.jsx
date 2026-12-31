import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, Modal, Field, FormGrid, FormActions, ErrorState, StructureFilters,
} from '../../components/admin/AcademicUI';
import * as api from '../../lib/academicStore';
import { useAuth } from '../../context/AuthContext';

const TYPES = ['Core', 'Elective', 'General Education', 'University Required'];

/** Scheme of studies: per degree program, the catalog courses taught in each semester. */
export default function AdminCurriculumPage() {
  const { can } = useAuth();
  const canEdit = can('admin.programs.edit');
  const { toast, flash } = useFlash();
  const [programs, setPrograms] = useState([]);
  const [programId, setProgramId] = useState('');
  const [where, setWhere] = useState({ facultyId: '', departmentId: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(null); // semester number
  const [form, setForm] = useState({});
  const [search, setSearch] = useState('');
  const [results, setResults] = useState(null); // null = still searching
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.listPrograms({ limit: 100 }).then((d) => {
      const items = d.items || [];
      setPrograms(items);
      if (items[0]) setProgramId((cur) => cur || items[0]._id);
    }).catch((e) => setError(e.message));
  }, []);

  const load = useCallback(() => {
    if (!programId) return undefined;
    let current = true;
    setLoading(true);
    setError('');
    api.getCurriculum(programId)
      .then((d) => { if (current) setData(d); })
      .catch((e) => { if (current) setError(e.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [programId]);
  useEffect(() => load(), [load]);

  useEffect(() => {
    if (!adding) return undefined;
    let current = true;
    setResults(null);
    const timer = setTimeout(() => {
      api.listCatalogCourses({ search, limit: 30 }).then((d) => { if (current) setResults(d.items || []); }).catch(() => { if (current) setResults([]); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [search, adding]);

  const inProgram = useMemo(() => new Set((data?.semesters || []).flatMap((s) => s.courses.map((c) => c.course._id))), [data]);

  // The course that will be added: the one picked, or else the first one in the list that is not in the program yet
  // (a browser shows that one as chosen, so it must also be the one that is saved).
  const canAdd = (c) => !inProgram.has(c._id);
  const chosen = (results || []).find((c) => c._id === form.catalogCourseId && canAdd(c)) || (results || []).find(canAdd) || null;

  function openAdd(number) {
    setAdding(number);
    setSearch('');
    setForm({ catalogCourseId: '', courseType: '' });
  }

  async function add(e) {
    e.preventDefault();
    if (!chosen) { flash(results ? 'Choose a course that is not in this program yet' : 'The course list is still loading'); return; }
    setSaving(true);
    try {
      await api.addCurriculumCourse({ programId, semesterNumber: adding, catalogCourseId: chosen._id, ...(form.courseType ? { courseType: form.courseType } : {}) });
      flash('Course added');
      setAdding(null);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function move(row, semesterNumber) {
    try {
      await api.updateCurriculumCourse(row._id, { semesterNumber: Number(semesterNumber) });
      flash(`Moved to semester ${semesterNumber}`);
      load();
    } catch (err) { flash(err.message, 'error'); }
  }

  async function remove(row) {
    if (!window.confirm(`Remove ${row.course.code} ${row.course.title} from this program? The catalog course itself is kept.`)) return;
    try {
      await api.removeCurriculumCourse(row._id);
      flash('Removed');
      load();
    } catch (err) { flash(err.message, 'error'); }
  }

  const total = data?.program?.totalSemesters || 8;

  // Faculty and department lists come from the programs themselves (each carries its department and faculty).
  const structure = useMemo(() => {
    const depts = new Map();
    const facs = new Map();
    programs.forEach((p) => {
      const d = p.departmentId;
      if (d?._id) depts.set(String(d._id), { _id: String(d._id), name: d.name, facultyId: d.facultyId });
      const f = d?.facultyId;
      if (f?._id) facs.set(String(f._id), { _id: String(f._id), name: f.name });
    });
    const byName = (a, b) => String(a.name).localeCompare(String(b.name));
    return { faculties: [...facs.values()].sort(byName), departments: [...depts.values()].sort(byName), programs };
  }, [programs]);

  // Picking a faculty or department narrows the program list; jump to its first program if the current one is outside it.
  function changeWhere(next) {
    setWhere(next);
    const inScope = programs.filter((p) => {
      const d = p.departmentId;
      if (next.departmentId) return String(d?._id || d) === next.departmentId;
      if (next.facultyId) return String(d?.facultyId?._id || d?.facultyId) === next.facultyId;
      return true;
    });
    if (inScope.length && !inScope.some((p) => p._id === programId)) setProgramId(inScope[0]._id);
  }

  return (
    <AcademicShell>
      <PageHead
        title="Curriculum"
        subtitle="Scheme of studies: the courses of each semester of a degree program. Use Class Sections → Offer courses to create a term's offerings from it."
        actions={(
          <div className="acad-filters">
            <StructureFilters lookups={structure} value={where} onChange={changeWhere} levels={['faculty', 'department']} />
            <StructureFilters
              lookups={structure}
              value={{ ...where, programId }}
              onChange={(v) => v.programId && setProgramId(v.programId)}
              levels={['program']}
              allPrograms={false}
              programLabel={(p) => `${p.code} · ${p.name}`}
            />
            {programs.length === 0 && <span className="text-sm text-[var(--ink-3,#64748b)]">No programs yet</span>}
          </div>
        )}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      {data && (
        <p className="text-sm text-[var(--feham-muted,#64748b)] mb-3">
          {data.program.department} · {total} semesters · {data.totalCredits} credit hours
        </p>
      )}
      {loading && !data && <p className="text-sm">Loading…</p>}
      <div className="adash-widget-grid">
        {(data?.semesters || []).map((sem) => (
          <section key={sem.number} className="tdash-card" aria-label={`Semester ${sem.number}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="font-semibold">Semester {sem.number}</h3>
              <span className="text-xs whitespace-nowrap">{sem.courses.length} courses · {sem.credits} CH</span>
            </div>
            {sem.courses.length === 0 && <p className="text-sm opacity-70">No courses yet.</p>}
            <ul className="space-y-2">
              {sem.courses.map((row) => (
                <li key={row._id} className="text-sm border-b border-black/5 pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <strong className="whitespace-nowrap">{row.course.code}</strong> {row.course.title}
                      <div className="text-xs opacity-70">{row.courseType} · {row.course.creditHours} CH{row.status !== 'Active' ? ' · Inactive' : ''}</div>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1 shrink-0">
                        <select
                          className="feham-field !py-1 !px-1 text-xs"
                          value={sem.number}
                          onChange={(e) => move(row, e.target.value)}
                          aria-label={`Move ${row.course.code} to semester`}
                        >
                          {Array.from({ length: total }, (_, i) => <option key={i + 1} value={i + 1}>S{i + 1}</option>)}
                        </select>
                        <button type="button" className="tdash-btn-ghost text-xs" onClick={() => remove(row)} aria-label={`Remove ${row.course.code}`}>✕</button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {canEdit && <button type="button" className="afac-view mt-3" onClick={() => openAdd(sem.number)}>+ Add course</button>}
          </section>
        ))}
      </div>
      {adding && (
        <Modal title={`Add course to semester ${adding}`} subtitle={data?.program?.name} onClose={() => setAdding(null)}>
          <form onSubmit={add}>
            <FormGrid>
              <Field label="Search catalog" className="sm:col-span-2">
                <input className="feham-field" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Course code or title" autoFocus />
              </Field>
              <Field label="Course" required className="sm:col-span-2">
                <select className="feham-field" value={chosen?._id || ''} onChange={(e) => setForm({ ...form, catalogCourseId: e.target.value })} size={6}>
                  {!results && <option value="" disabled>Loading courses…</option>}
                  {results?.length === 0 && <option value="" disabled>No course matches “{search}”</option>}
                  {(results || []).map((c) => (
                    <option key={c._id} value={c._id} disabled={inProgram.has(c._id)}>
                      {c.code} · {c.title}{inProgram.has(c._id) ? ' (already in program)' : ''}
                    </option>
                  ))}
                </select>
                <span className="text-xs tdash-muted" role="status">{chosen ? `Selected: ${chosen.code} · ${chosen.title}` : results?.length ? 'Every course in this list is already in the program.' : ''}</span>
              </Field>
              <Field label="Type in this program">
                <select className="feham-field" value={form.courseType} onChange={(e) => setForm({ ...form, courseType: e.target.value })}>
                  <option value="">Same as catalog</option>
                  {TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setAdding(null)} saving={saving} submitLabel="Add" />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}
