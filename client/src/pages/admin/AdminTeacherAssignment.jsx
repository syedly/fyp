/**
 * Admin: Teacher Course Assignment — the whole flow on one page.
 * Academic year → term → faculty → program → semester → curriculum course → section → ranked teachers → confirm.
 * The server decides eligibility (faculty/department association), duplicates and the workload limit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CheckCircle2, GraduationCap, Search, Sparkles, UserMinus, UserPlus,
} from 'lucide-react';
import {
  AcademicShell, PageHead, Toast, useFlash, Modal, ErrorState, EmptyState,
} from '../../components/admin/AcademicUI';
import { LoadingState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../lib/teacherAssignmentStore';

const { creditText, ordinal } = api;

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

function WorkloadBar({ load, limit }) {
  const pct = Math.min(100, Math.round((load / Math.max(limit, 1)) * 100));
  const tone = load > limit ? 'is-over' : pct >= 85 ? 'is-near' : '';
  return (
    <span className={`tasg-bar ${tone}`} aria-label={`${load} of ${limit} credit hours`}>
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

function TeacherCard({ t, credit, onSelect, busy }) {
  return (
    <li className={`tasg-teacher ${t.matchedSpecialties.length ? 'is-match' : ''}`}>
      <div className="tasg-teacher-head">
        <div>
          <strong>{t.name}</strong>
          <span className="tdash-muted text-xs">{[t.designation, t.employeeId].filter(Boolean).join(' · ') || t.email}</span>
        </div>
        {t.matchedSpecialties.length > 0 && (
          <span className="tasg-badge is-match"><Sparkles className="w-3 h-3" aria-hidden="true" /> Recommended</span>
        )}
      </div>
      <dl className="tasg-facts">
        <div><dt>Faculty</dt><dd>{t.faculties.join(', ') || '—'}</dd></div>
        <div><dt>Departments</dt><dd>{t.departments.join(', ') || '—'}</dd></div>
        <div><dt>Qualification</dt><dd>{t.qualification || '—'}</dd></div>
        <div><dt>Assigned courses</dt><dd>{t.assignedCourses}</dd></div>
      </dl>
      {t.specialties.length > 0 && (
        <ul className="tasg-tags" aria-label="Specialties">
          {t.specialties.map((s) => (
            <li key={s} className={t.matchedSpecialties.includes(s) ? 'is-match' : ''}>{s}</li>
          ))}
        </ul>
      )}
      <div className="tasg-teacher-foot">
        <div className="tasg-load">
          <span>Workload <strong>{t.workload}</strong> / {t.limit} CH{credit ? <> → {t.workloadAfter}</> : null}</span>
          <WorkloadBar load={t.workloadAfter} limit={t.limit} />
          <span className={`tasg-avail ${t.available ? 'is-ok' : 'is-full'}`}>{t.availability}</span>
        </div>
        <button type="button" className="tdash-btn-primary" onClick={() => onSelect(t)} disabled={busy}>
          <UserPlus className="w-4 h-4" aria-hidden="true" /> Select teacher
        </button>
      </div>
    </li>
  );
}

export default function AdminTeacherAssignmentPage() {
  const { can } = useAuth();
  const canManage = can('admin.allocation.manage');
  const canOverride = can('admin.workload.override');
  const { toast, flash } = useFlash();

  const [opts, setOpts] = useState(null);
  const [optsError, setOptsError] = useState('');
  const [sel, setSel] = useState({ sessionId: '', semesterId: '', facultyId: '', programId: '', semesterNumber: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [courseId, setCourseId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [role, setRole] = useState('Primary');
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [teachers, setTeachers] = useState({ items: [], total: 0, page: 1, pages: 1, recommended: 0 });
  const [tLoading, setTLoading] = useState(false);
  const [tError, setTError] = useState('');
  const [picked, setPicked] = useState(null); // { teacher, workload }
  const [override, setOverride] = useState({ on: false, reason: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    api.fetchOptions().then((d) => {
      setOpts(d);
      const active = d.sessions.find((s) => s.status === 'Active') || d.sessions[0];
      const term = active && (d.terms.find((x) => String(x.sessionId) === String(active._id) && x.status === 'Active')
        || d.terms.find((x) => String(x.sessionId) === String(active._id)));
      setSel((s) => ({ ...s, sessionId: active?._id || '', semesterId: term?._id || '' }));
    }).catch((e) => setOptsError(e.message));
  }, []);

  const terms = useMemo(() => (opts?.terms || []).filter((x) => String(x.sessionId) === String(sel.sessionId)), [opts, sel.sessionId]);
  const programs = useMemo(() => (opts?.programs || []).filter((p) => String(p.facultyId) === String(sel.facultyId)), [opts, sel.facultyId]);
  const deptName = useMemo(() => new Map((opts?.departments || []).map((d) => [String(d._id), d.name])), [opts]);
  const program = programs.find((p) => String(p._id) === String(sel.programId));
  const ready = sel.semesterId && sel.programId && sel.semesterNumber;

  // Changing the year or term keeps the program semester; changing the faculty clears the program below it.
  function choose(key, value) {
    const next = { ...sel, [key]: value };
    if (key === 'facultyId') { next.programId = ''; next.semesterNumber = ''; }
    if (key === 'programId') {
      const p = (opts?.programs || []).find((x) => String(x._id) === String(value));
      if (!p || Number(next.semesterNumber) > (p.totalSemesters || 8)) next.semesterNumber = '';
    }
    if (key === 'sessionId') {
      const term = (opts?.terms || []).find((x) => String(x.sessionId) === String(value) && x.status === 'Active')
        || (opts?.terms || []).find((x) => String(x.sessionId) === String(value));
      next.semesterId = term?._id || '';
    }
    setSel(next);
    setCourseId('');
    setPicked(null);
  }

  const loadCourses = useCallback(() => {
    if (!ready) { setData(null); return; }
    setLoading(true);
    setError('');
    api.fetchCourses({ semesterId: sel.semesterId, programId: sel.programId, semesterNumber: sel.semesterNumber })
      .then((d) => {
        setData(d);
        setSectionId((cur) => (d.sections.some((s) => String(s._id) === String(cur)) ? cur : (d.sections[0]?._id || '')));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [ready, sel.semesterId, sel.programId, sel.semesterNumber]);
  useEffect(() => { loadCourses(); }, [loadCourses]);

  const course = data?.courses.find((c) => String(c._id) === String(courseId)) || null;
  const section = data?.sections.find((s) => String(s._id) === String(sectionId)) || null;
  const current = course?.sections.find((s) => String(s.sectionId) === String(sectionId))?.assignments || [];

  // Only the latest request may update the list (a slower earlier search must not overwrite a newer one).
  const teacherReq = useRef(0);
  const loadTeachers = useCallback((page = 1) => {
    if (!courseId) return;
    const id = ++teacherReq.current;
    setTLoading(true);
    setTError('');
    api.fetchTeachers({ catalogCourseId: courseId, q: query, page, limit: 10 })
      .then((d) => { if (id === teacherReq.current) setTeachers((prev) => (page > 1 ? { ...d, items: [...prev.items, ...d.items] } : d)); })
      .catch((e) => { if (id === teacherReq.current) setTError(e.message); })
      .finally(() => { if (id === teacherReq.current) setTLoading(false); });
  }, [courseId, query]);
  useEffect(() => { loadTeachers(1); }, [loadTeachers]);

  async function pick(teacher) {
    setSaveError('');
    setOverride({ on: false, reason: '' });
    setPicked({ teacher, workload: null });
    try {
      const w = await api.fetchWorkload(teacher._id);
      setPicked({ teacher, workload: w });
    } catch (e) {
      setSaveError(e.message);
    }
  }

  async function confirm() {
    setSaving(true);
    setSaveError('');
    try {
      const res = await api.assignTeacher({
        semesterId: sel.semesterId, sectionId, catalogCourseId: courseId, teacherId: picked.teacher._id, instructorRole: role,
        ...(override.on ? { overrideWorkload: true, overrideReason: override.reason } : {}),
      });
      flash(`${res.item.teacher.name} assigned to ${res.item.course.code} · section ${res.item.section} (${res.item.role})`);
      setPicked(null);
      loadCourses();
      loadTeachers(1);
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(a) {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remove ${a.teacher?.name} (${a.role}) from ${course.code} section ${section?.name}?`)) return;
    try {
      await api.cancelAssignment(a._id);
      flash('Assignment removed; it stays in the assignment history');
      loadCourses();
      loadTeachers(1);
    } catch (e) {
      flash(e.message);
    }
  }

  const credit = course?.credits.total || 0;
  const over = picked?.workload ? picked.workload.creditHours + credit > picked.workload.limit : false;
  const blocked = over && (!override.on || override.reason.trim().length < 3);

  if (optsError) return <AcademicShell><ErrorState message={optsError} onRetry={() => window.location.reload()} /></AcademicShell>;

  return (
    <AcademicShell>
      <PageHead
        title="Teacher Course Assignment"
        subtitle="Choose the year, term, faculty, program and semester, pick a course and section, then select a teacher. Teachers of the course's faculty and department are listed, best matches first."
      />
      <Toast message={toast} />

      <section className="tdash-card tasg-filters" aria-label="Select program semester">
        <label>
          <span>1 · Academic year</span>
          <select className="feham-field" value={sel.sessionId} onChange={(e) => choose('sessionId', e.target.value)}>
            <option value="">Select year</option>
            {(opts?.sessions || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </label>
        <label>
          <span>2 · Term</span>
          <select className="feham-field" value={sel.semesterId} onChange={(e) => choose('semesterId', e.target.value)} disabled={!sel.sessionId}>
            <option value="">{sel.sessionId ? 'Select term' : 'Choose a year first'}</option>
            {terms.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </label>
        <label>
          <span>3 · Faculty</span>
          <select className="feham-field" value={sel.facultyId} onChange={(e) => choose('facultyId', e.target.value)} disabled={!sel.semesterId}>
            <option value="">Select faculty</option>
            {(opts?.faculties || []).map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
          </select>
        </label>
        <label>
          <span>4 · Degree program</span>
          <select className="feham-field" value={sel.programId} onChange={(e) => choose('programId', e.target.value)} disabled={!sel.facultyId}>
            <option value="">{sel.facultyId ? 'Select program' : 'Choose a faculty first'}</option>
            {programs.map((p) => <option key={p._id} value={p._id}>{p.code} · {p.name} ({deptName.get(String(p.departmentId)) || '—'})</option>)}
          </select>
        </label>
        <label>
          <span>5 · Semester</span>
          <select className="feham-field" value={sel.semesterNumber} onChange={(e) => choose('semesterNumber', e.target.value)} disabled={!sel.programId}>
            <option value="">Select semester</option>
            {Array.from({ length: program?.totalSemesters || 8 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{ordinal(n)} Semester</option>)}
          </select>
        </label>
      </section>

      {!opts && <LoadingState text="Loading academic structure…" />}
      {opts && !ready && (
        <EmptyState title="Choose a program semester">Courses of that semester appear here with their credit hours and current teachers.</EmptyState>
      )}
      {ready && loading && !data && <LoadingState text="Loading courses…" />}
      {ready && error && <ErrorState message={error} onRetry={loadCourses} />}

      {ready && data && (
        <div className="tasg-layout">
          <section className="tdash-card tasg-courses" aria-label="Courses">
            <header className="tasg-head">
              <h2><BookOpen className="w-4 h-4" aria-hidden="true" /> 6 · Courses — {data.program.code} {ordinal(data.semesterNumber)} semester</h2>
              <span className="tdash-muted text-xs">{data.courses.length} course(s) · {data.courses.reduce((n, c) => n + c.credits.total, 0)} credit hours</span>
            </header>
            {!data.sections.length && (
              <p className="tasg-note" role="status">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                No section of {data.program.code} semester {data.semesterNumber} in {data.term.name} yet. <Link to="/admin/sections">Create a section</Link> (or add a student to this program semester) to assign teachers.
              </p>
            )}
            {!data.courses.length ? (
              <EmptyState title="No curriculum for this semester">Add courses to this semester on the <Link to="/admin/curriculum">Curriculum</Link> page.</EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="afac-table w-full tasg-table">
                  <thead>
                    <tr>
                      <th>Course · teachers by section</th><th className="tasg-num"><span className="tasg-long">Theory</span><abbr className="tasg-short" title="Theory credit hours">T</abbr></th><th className="tasg-num"><span className="tasg-long">Practical</span><abbr className="tasg-short" title="Practical credit hours">P</abbr></th><th className="tasg-num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.courses.map((c) => (
                      <tr
                        key={c._id}
                        className={String(c._id) === String(courseId) ? 'is-selected' : ''}
                        onClick={() => { setCourseId(c._id); setPicked(null); }}
                      >
                        <td>
                          <span className="tasg-code">{c.code}</span>
                          <button type="button" className="tasg-link" onClick={(e) => { e.stopPropagation(); setCourseId(c._id); setPicked(null); }}>{c.title}</button>
                          <span className="tdash-muted text-xs block">{c.courseType} · {c.department?.name || '—'}</span>
                          <ul className="tasg-sections">
                            {c.sections.map((s) => (
                              <li key={s.sectionId}>
                                <span className="tasg-sec">{s.name}</span>
                                {s.assignments.length
                                  ? s.assignments.map((a) => <span key={a._id} className={`tasg-who ${a.role === 'Assistant' ? 'is-assist' : ''}`}>{a.teacher?.name}{a.role === 'Assistant' ? ' (Asst.)' : ''}</span>)
                                  : <span className="tasg-who is-none">Not assigned</span>}
                              </li>
                            ))}
                            {!c.sections.length && <li className="tdash-muted text-xs">No sections</li>}
                          </ul>
                        </td>
                        <td className="tasg-num">{c.credits.theory}</td>
                        <td className="tasg-num">{c.credits.practical}</td>
                        <td className="tasg-num"><strong>{c.credits.total}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="tdash-card tasg-panel" aria-label="Assign a teacher">
            {!course ? (
              <EmptyState title="Select a course">Click a course to see eligible teachers with their specialties and workload.</EmptyState>
            ) : (
              <>
                <header className="tasg-head">
                  <h2><GraduationCap className="w-4 h-4" aria-hidden="true" /> {course.code} {course.title}</h2>
                  <span className="tasg-badge">{creditText(course.credits)} CH</span>
                </header>
                <p className="tdash-muted text-xs">{course.faculty?.name} · {course.department?.name}</p>

                <div className="tasg-row">
                  <label>
                    <span>Section</span>
                    <select className="feham-field" value={sectionId} onChange={(e) => { setSectionId(e.target.value); setPicked(null); }} disabled={!data.sections.length}>
                      {!data.sections.length && <option value="">No sections</option>}
                      {data.sections.map((s) => <option key={s._id} value={s._id}>{s.name} ({s.shift})</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Instructor role</span>
                    <select className="feham-field" value={role} onChange={(e) => setRole(e.target.value)}>
                      <option value="Primary">Primary teacher</option>
                      <option value="Assistant">Assistant teacher</option>
                    </select>
                  </label>
                </div>

                {section && (
                  <div className="tasg-current">
                    <h3>Current teachers · section {section.name}</h3>
                    {current.length ? (
                      <ul>
                        {current.map((a) => (
                          <li key={a._id}>
                            <span><strong>{a.teacher?.name}</strong> · {a.role}{a.override ? ' · workload override' : ''}</span>
                            {canManage && (
                              <button type="button" className="tdash-btn-ghost sm" onClick={() => remove(a)}>
                                <UserMinus className="w-4 h-4" aria-hidden="true" /> Remove
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="tdash-muted text-sm">No teacher yet.</p>}
                    {role === 'Primary' && current.some((a) => a.role === 'Primary') && (
                      <p className="tdash-muted text-xs">Assigning a new primary teacher replaces the current one (kept in the history).</p>
                    )}
                  </div>
                )}

                <div className="tasg-search afac-search">
                  <Search className="w-4 h-4" aria-hidden="true" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teachers by name, ID or specialty" aria-label="Search teachers" />
                </div>
                <p className="tdash-muted text-xs" aria-live="polite">
                  {tLoading ? 'Loading teachers…' : `${teachers.total} eligible teacher(s) from ${course.department?.name || 'this department'}${teachers.recommended ? ` · ${teachers.recommended} with matching specialties` : ''}`}
                </p>
                {tError && <ErrorState message={tError} onRetry={() => loadTeachers(1)} />}
                {!tLoading && !tError && !teachers.items.length && (
                  <EmptyState title="No eligible teachers">
                    Only active teachers associated with {course.faculty?.name} · {course.department?.name} are listed. Add the association on the teacher&apos;s profile.
                  </EmptyState>
                )}
                <ul className="tasg-teachers">
                  {teachers.items.map((t) => (
                    <TeacherCard key={t._id} t={t} credit={credit} busy={!canManage || !section} onSelect={pick} />
                  ))}
                </ul>
                {teachers.page < teachers.pages && (
                  <button type="button" className="tdash-btn-ghost w-full" onClick={() => loadTeachers(teachers.page + 1)} disabled={tLoading}>
                    Show more teachers
                  </button>
                )}
                {!canManage && <p className="tdash-muted text-xs">You can view assignments; changing them needs the “Course Allocation — Manage” right.</p>}
              </>
            )}
          </section>
        </div>
      )}

      {picked && course && section && (
        <Modal title="Confirm assignment" subtitle="Check the details before saving." onClose={() => !saving && setPicked(null)} wide>
          <dl className="tasg-summary">
            <div><dt>Academic year</dt><dd>{opts.sessions.find((s) => String(s._id) === String(sel.sessionId))?.name}</dd></div>
            <div><dt>Term</dt><dd>{data.term.name}</dd></div>
            <div><dt>Faculty</dt><dd>{course.faculty?.name}</dd></div>
            <div><dt>Department</dt><dd>{course.department?.name}</dd></div>
            <div><dt>Program</dt><dd>{data.program.name}</dd></div>
            <div><dt>Semester</dt><dd>{ordinal(data.semesterNumber)} Semester</dd></div>
            <div><dt>Course</dt><dd>{course.code} {course.title}</dd></div>
            <div><dt>Credit hours</dt><dd>{creditText(course.credits)}</dd></div>
            <div><dt>Section</dt><dd>{section.name}</dd></div>
            <div><dt>Teacher</dt><dd>{picked.teacher.name}</dd></div>
            <div><dt>Instructor role</dt><dd>{role === 'Assistant' ? 'Assistant Teacher' : 'Primary Teacher'}</dd></div>
          </dl>

          <h3 className="tasg-sub">Current workload of {picked.teacher.name}</h3>
          {!picked.workload ? <LoadingState text="Loading workload…" /> : (
            <>
              {picked.workload.rows.length ? (
                <div className="overflow-x-auto">
                  <table className="afac-table w-full">
                    <thead><tr><th>Course</th><th>Program</th><th>Section</th><th>Role</th><th className="text-right">Credit hours</th></tr></thead>
                    <tbody>
                      {picked.workload.rows.map((r) => (
                        <tr key={r.allocationId}><td>{r.code} {r.title}</td><td>{r.program}</td><td>{r.section}</td><td>{r.role}</td><td className="text-right">{r.creditHours}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="tdash-muted text-sm">No active assignments.</p>}
              <p className="tasg-total">
                Now {picked.workload.creditHours} CH · after this assignment <strong>{picked.workload.creditHours + credit} CH</strong> · limit {picked.workload.limit} CH
              </p>
              {over && (
                <div className="tasg-warn" role="alert">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                  <div>
                    <p><strong>Workload limit exceeded.</strong> {picked.teacher.name} would teach {picked.workload.creditHours + credit} credit hours, above the limit of {picked.workload.limit}.</p>
                    {canOverride ? (
                      <>
                        <label className="tasg-check">
                          <input type="checkbox" checked={override.on} onChange={(e) => setOverride((o) => ({ ...o, on: e.target.checked }))} />
                          Override the limit (recorded in the assignment history)
                        </label>
                        {override.on && (
                          <textarea
                            className="feham-field"
                            rows={2}
                            maxLength={300}
                            placeholder="Reason for the override (required)"
                            value={override.reason}
                            onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))}
                          />
                        )}
                      </>
                    ) : <p>Choose another teacher, or ask an administrator with the “Override Teacher Workload Limit” right.</p>}
                  </div>
                </div>
              )}
            </>
          )}
          {saveError && <p className="afac-modal-error" role="alert">{saveError}</p>}
          <footer className="afac-modal-foot">
            <button type="button" className="tdash-btn-ghost" onClick={() => setPicked(null)} disabled={saving}>Cancel</button>
            <button type="button" className="tdash-btn-primary" onClick={confirm} disabled={saving || !picked.workload || blocked}>
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> {saving ? 'Saving…' : 'Confirm assignment'}
            </button>
          </footer>
        </Modal>
      )}
    </AcademicShell>
  );
}
