/**
 * Course outlines: every course the account may see (a Dean: the own faculty), or the courses of a degree program semester
 * by semester. Opening one shows the outline; holders of "Course Outlines — Edit" change it there.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  AcademicShell, DataTable, EmptyState, ErrorState, LoadingState, Modal, PageHead, Pager, StructureFilters, Toolbar,
} from '../../components/admin/AcademicUI';
import SyllabusEditor from '../../components/admin/SyllabusEditor';
import { missingParts, PART_COUNT } from '../../components/admin/CourseOutline';
import { usePagedList } from '../../hooks/useCrudList';
import * as api from '../../lib/academicStore';

export default function AdminOutlinesPage() {
  const [lookups, setLookups] = useState({});
  const [where, setWhere] = useState({ facultyId: '', departmentId: '', programId: '' });
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const { facultyId, departmentId, programId } = where;
  useEffect(() => { api.fetchLookups().then(setLookups).catch(() => {}); }, []);
  useEffect(() => { const id = setTimeout(() => setSearch(typed.trim()), 350); return () => clearTimeout(id); }, [typed]);
  const byProgram = programId && !search;
  const { items, loading, error, load, pager } = usePagedList(useCallback((page) => api.listCatalogCourses({ facultyId, departmentId, programId, search, ...page }), [facultyId, departmentId, programId, search]));

  return (
    <AcademicShell>
      <PageHead title="Course Outlines" subtitle="Description, objectives, weekly plan, topics, textbooks and assessment criteria of every course. Choose a degree program to see its curriculum semester by semester." />
      <Toolbar search={typed} setSearch={setTyped} searchPlaceholder="Course code or title…" filters={<StructureFilters lookups={lookups} value={where} onChange={setWhere} programLabel={(p) => `${p.code} · ${p.name}`} />} />
      {byProgram ? <ProgramOutlines programId={programId} onOpen={setOpen} /> : (
        <>
          {error && <ErrorState message={error} onRetry={load} />}
          <DataTable
            loading={loading}
            rows={items}
            filtered={!!(search || facultyId || departmentId)}
            empty={<EmptyState title="No courses yet">Add courses under University Structure → Courses.</EmptyState>}
            columns={[
              { key: 'code', label: 'Course', render: (r) => <><strong>{r.code}</strong> {r.title}</> },
              { key: 'dept', label: 'Department', render: (r) => r.departmentId?.name || '—' },
              { key: 'ch', label: 'Credit hours', render: (r) => r.creditHours ?? '—' },
              { key: 'parts', label: 'Outline', render: (r) => { const m = missingParts(r); return m.length === 0 ? <span className="tt-tag tt-green">Complete</span> : <span className="tt-tag tt-amber" title={`Missing: ${m.join(', ')}`}>{PART_COUNT - m.length} of {PART_COUNT} parts</span>; } },
              { key: 'a', label: '', render: (r) => <button type="button" className="afac-view" onClick={() => setOpen(r)}>Open outline</button> },
            ]}
          />
          <Pager {...pager} />
        </>
      )}
      {open && (
        <Modal title={`${open.code} ${open.title}`} subtitle="Course outline" onClose={() => { setOpen(null); if (!byProgram) load(); }} wide>
          <SyllabusEditor courseId={open._id} />
        </Modal>
      )}
    </AcademicShell>
  );
}

/** The curriculum of one program: the courses of each semester with their outlines. */
function ProgramOutlines({ programId, onOpen }) {
  const [state, setState] = useState({});
  useEffect(() => {
    let alive = true;
    setState({});
    api.getCurriculum(programId).then((data) => alive && setState({ data })).catch((e) => alive && setState({ error: e.message }));
    return () => { alive = false; };
  }, [programId]);
  if (state.error) return <ErrorState message={state.error} />;
  if (!state.data) return <LoadingState />;
  const { program, semesters, totalCredits } = state.data;
  return (
    <>
      <p className="text-sm tdash-muted mb-3">{program.name} · {semesters.length} semesters · {totalCredits} credit hours</p>
      <div className="adash-widget-grid">
        {semesters.map((s) => (
          <section key={s.number} className="tdash-card" aria-label={`Semester ${s.number}`}>
            <div className="flex items-center justify-between gap-2 mb-2"><h3 className="font-semibold">Semester {s.number}</h3><span className="text-xs whitespace-nowrap">{s.courses.length} courses · {s.credits} CH</span></div>
            {s.courses.length === 0 && <p className="text-sm opacity-70">No courses yet.</p>}
            <ul className="space-y-1">
              {s.courses.map((r) => (
                <li key={r._id}><button type="button" className="outline-link" onClick={() => onOpen(r.course)}><span><strong>{r.course.code}</strong> {r.course.title}</span><small>{r.courseType} · {r.course.creditHours} CH</small></button></li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
