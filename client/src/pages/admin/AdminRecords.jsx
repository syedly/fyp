/**
 * Student records (spec v2 Phase 14): the register of admissions, promotions, semester / section / program
 * changes, standing changes and graduations (Excel, CSV, PDF); promotion and graduation of whole classes; and one
 * student's full record with course enrollments (PDF) and a change of standing. The server enforces
 * admin.students.view / admin.students.manage and checks who can be promoted or graduated.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GraduationCap, FileDown, ScrollText, TrendingUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as academic from '../../lib/academicStore';
import * as rec from '../../lib/recordsStore';
import { AcademicShell, DataTable, EmptyState, ErrorState, LoadingState, PageHead, Toast, useFlash } from '../../components/admin/AcademicUI';
import ExportButtons from '../../components/ExportButtons';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const Badge = ({ type }) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${rec.TYPE_STYLE[type] || ''}`}>{rec.TYPE_LABEL[type] || type}</span>;

function Register({ lookups, openStudent }) {
  const [f, setF] = useState({ type: '', programId: '', from: '', to: '', page: 1 });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { setErr(''); return rec.register(f).then(setData).catch((e) => setErr(friendlyError(e))); }, [f]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, page: 1 });
  const { page: _p, ...filters } = f;
  return (
    <>
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {['Admitted', 'Promoted', 'Graduated', 'StatusChanged'].map((k) => (
            <div key={k} className="tdash-card p-3"><p className="text-xs text-gray-500">{rec.TYPE_LABEL[k]}</p><p className="text-xl font-bold text-[#1e2f4d]">{data.byType?.[k] || 0}</p></div>
          ))}
        </div>
      )}
      <div className="m-filters flex flex-wrap gap-2 items-end mb-3">
        <select className="feham-field sm:!w-44" value={f.type} onChange={set('type')} aria-label="Event"><option value="">All events</option>{Object.entries(rec.TYPE_LABEL).filter(([k]) => k !== 'Enrolled').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="feham-field sm:!w-52" value={f.programId} onChange={set('programId')} aria-label="Program"><option value="">All programs</option>{lookups.programs.map((p) => <option key={p._id} value={p._id}>{p.code ? `${p.code} · ` : ''}{p.name}</option>)}</select>
        <label className="text-xs">From<input type="date" className="feham-field" value={f.from} onChange={set('from')} /></label>
        <label className="text-xs">To<input type="date" className="feham-field" value={f.to} onChange={set('to')} /></label>
        <div className="flex-1" />
        <ExportButtons onExport={(type) => rec.exportRegister(filters, type).catch((e) => setErr(friendlyError(e)))} pdf={() => rec.exportRegister(filters, 'pdf').catch((e) => setErr(friendlyError(e)))} />
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={!data && !err}
        rows={data?.items || []}
        empty={<EmptyState title="No record changes match" />}
        columns={[
          { key: 'd', label: 'Date', render: (i) => <span className="whitespace-nowrap">{fmtDate(i.at)}</span> },
          { key: 's', label: 'Student', render: (i) => (i.student ? <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => openStudent(i.student._id)}>{i.student.name}<div className="text-xs text-gray-400">{i.student.registrationNo}</div></button> : '—') },
          { key: 't', label: 'Event', render: (i) => <Badge type={i.type} /> },
          { key: 'x', label: 'Details', render: (i) => <span>{i.detail}{i.remarks ? <div className="text-xs text-gray-500">{i.remarks}</div> : null}</span> },
          { key: 'b', label: 'By', render: (i) => <span className="text-xs">{i.by || '—'}<div className="text-gray-400">{i.source}</div></span> },
        ]}
      />
      {data && data.pages > 1 && (
        <div className="flex justify-end items-center gap-2 mt-3 text-sm">
          <button type="button" className="tdash-btn-ghost" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Previous</button>
          <span>Page {data.page} of {data.pages}</span>
          <button type="button" className="tdash-btn-ghost" disabled={f.page >= data.pages} onClick={() => setF({ ...f, page: f.page + 1 })}>Next</button>
        </div>
      )}
    </>
  );
}

function Promotion({ lookups, flash, openStudent }) {
  const [programId, setProgramId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [list, setList] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [toSection, setToSection] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const sections = useMemo(() => lookups.sections.filter((s) => !programId || String(s.programId) === String(programId)), [lookups, programId]);
  const load = useCallback(() => {
    if (!programId && !sectionId) { setList(null); return undefined; }
    setErr('');
    return rec.candidates({ programId, sectionId }).then((d) => { setList(d.items); setPicked(new Set()); }).catch((e) => setErr(friendlyError(e)));
  }, [programId, sectionId]);
  useEffect(() => { load(); }, [load]);

  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = (list || []).filter((s) => picked.has(String(s._id)));
  const allOf = (key) => setPicked(new Set((list || []).filter((s) => s[key]).map((s) => String(s._id))));

  async function act(kind) {
    const ids = chosen.map((s) => s._id);
    const what = kind === 'promote' ? `Promote ${ids.length} student(s) to their next semester${toSection ? ' and move them to the chosen section' : ''}?` : `Record ${ids.length} student(s) as graduated? This cannot be undone here.`;
    if (!ids.length || !window.confirm(what)) return;
    setBusy(true); setErr(''); setResult(null);
    try {
      const r = kind === 'promote' ? await rec.promote({ studentIds: ids, toSectionId: toSection || undefined, remarks }) : await rec.graduate({ studentIds: ids, remarks });
      setResult({ kind, done: kind === 'promote' ? r.promoted : r.graduated, skipped: r.skipped || [] });
      flash(kind === 'promote' ? `Promoted ${r.promoted} student(s)` : `Graduated ${r.graduated} student(s)`);
      load();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="m-filters flex flex-wrap gap-2 items-end mb-3">
        <label className="text-xs">Program<select className="feham-field sm:!w-56" value={programId} onChange={(e) => { setProgramId(e.target.value); setSectionId(''); }}><option value="">Choose…</option>{lookups.programs.map((p) => <option key={p._id} value={p._id}>{p.code ? `${p.code} · ` : ''}{p.name}</option>)}</select></label>
        <label className="text-xs">Section<select className="feham-field sm:!w-44" value={sectionId} onChange={(e) => setSectionId(e.target.value)}><option value="">All sections</option>{sections.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</select></label>
      </div>
      <ErrorState message={err} />
      {result && (
        <div className="feham-card p-3 mb-3 text-sm" role="status">
          <p className="font-semibold">{result.kind === 'promote' ? 'Promoted' : 'Graduated'}: {result.done}</p>
          {result.skipped.length > 0 && <ul className="mt-1 text-gray-600 list-disc pl-5">{result.skipped.map((s) => <li key={s._id}>{s.name || 'Unknown'}: {s.reason}</li>)}</ul>}
        </div>
      )}
      {!programId && !sectionId ? <EmptyState title="Choose a program or a section">Students who can be promoted or graduated are listed here.</EmptyState> : !list ? <LoadingState /> : (
        <>
          <div className="flex flex-wrap gap-2 mb-2 text-sm">
            <button type="button" className="tdash-btn-ghost" onClick={() => allOf('canPromote')}>Select all who can be promoted</button>
            <button type="button" className="tdash-btn-ghost" onClick={() => allOf('canGraduate')}>Select all in the final semester</button>
            <button type="button" className="tdash-btn-ghost" onClick={() => setPicked(new Set())}>Clear</button>
          </div>
          <DataTable
            rows={list}
            empty={<EmptyState title="No students here" />}
            columns={[
              { key: 'c', label: '', render: (s) => <input type="checkbox" aria-label={`Select ${s.name}`} checked={picked.has(String(s._id))} disabled={!s.canPromote && !s.canGraduate} onChange={() => toggle(String(s._id))} /> },
              { key: 'n', label: 'Student', render: (s) => <button type="button" className="text-left hover:underline" onClick={() => openStudent(s._id)}>{s.name}<div className="text-xs text-gray-400">{s.registrationNo || s.email}</div></button> },
              { key: 's', label: 'Section', render: (s) => s.section || '—' },
              { key: 'm', label: 'Semester', render: (s) => `${s.semester || 1} of ${s.totalSemesters || 8}` },
              { key: 'st', label: 'Standing', render: (s) => s.standing },
              { key: 'e', label: 'Can be', render: (s) => (s.canPromote ? <span className="text-emerald-700 text-sm">Promoted</span> : s.canGraduate ? <span className="text-violet-700 text-sm">Graduated</span> : <span className="text-xs text-gray-500">{s.reason}</span>) },
            ]}
          />
          <div className="feham-card p-3 mt-3 flex flex-wrap gap-2 items-end">
            <p className="text-sm w-full text-gray-600">{chosen.length} selected · {chosen.filter((s) => s.canPromote).length} can be promoted · {chosen.filter((s) => s.canGraduate).length} can graduate</p>
            <label className="text-xs">Move to section (optional)<select className="feham-field !w-48" value={toSection} onChange={(e) => setToSection(e.target.value)}><option value="">Keep their section</option>{sections.map((s) => <option key={s._id} value={s._id}>{s.name}{s.semesterNumber ? ` (sem ${s.semesterNumber})` : ''}</option>)}</select></label>
            <label className="text-xs flex-1 min-w-[12rem]">Remarks<input className="feham-field" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Fall 2026 results" /></label>
            <button type="button" className="tdash-btn-primary" disabled={busy || !chosen.some((s) => s.canPromote)} onClick={() => act('promote')}><TrendingUp className="w-4 h-4" /> Promote</button>
            <button type="button" className="tdash-btn-ghost" disabled={busy || !chosen.some((s) => s.canGraduate)} onClick={() => act('graduate')}><GraduationCap className="w-4 h-4" /> Graduate</button>
          </div>
        </>
      )}
    </>
  );
}

function StudentFile({ lookups, id, setId, canManage, flash }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [standing, setStanding] = useState({ academicStatus: 'Withdrawn', remarks: '' });
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const load = useCallback(() => {
    if (!id) return undefined;
    setData(null); setErr('');
    return rec.studentRecord(id).then(setData).catch((e) => setErr(friendlyError(e)));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const matches = search.trim().length >= 2 ? lookups.students.filter((s) => `${s.name} ${s.email}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 8) : [];

  async function saveStanding(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await rec.setStanding(id, standing); flash('Standing updated'); setStanding({ academicStatus: 'Withdrawn', remarks: '' }); load(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }

  const s = data?.student;
  return (
    <>
      <div className="relative max-w-md mb-4">
        <input className="feham-field" placeholder="Find a student by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a student" />
        {matches.length > 0 && (
          <ul className="absolute z-10 left-0 right-0 bg-white border rounded-lg shadow mt-1">
            {matches.map((m) => <li key={m._id}><button type="button" className="w-full text-left px-3 py-2 hover:bg-gray-50 text-sm" onClick={() => { setId(m._id); setSearch(''); }}>{m.name}<span className="text-xs text-gray-400"> · {m.email}</span></button></li>)}
          </ul>
        )}
      </div>
      <ErrorState message={err} />
      {!id ? <EmptyState title="Choose a student">Their admission, enrollments, promotions and graduation appear here.</EmptyState> : !data ? !err && <LoadingState /> : (
        <div className="space-y-4">
          <div className="feham-card p-4 flex flex-wrap gap-4 justify-between">
            <div>
              <h3 className="text-lg font-semibold text-[#1e2f4d]">{s.name}</h3>
              <p className="text-sm text-gray-500">{s.registrationNo || 'No roll no.'} · {s.email}</p>
              <p className="text-sm mt-1">{s.program || 'No program'} · {s.section || 'no section'} · semester {s.semester || '—'} of {s.totalSemesters || '—'}</p>
              <p className="text-sm mt-1">Standing: <strong>{s.standing}</strong>{s.graduatedAt ? ` on ${fmtDate(s.graduatedAt)}` : ''}</p>
            </div>
            <button type="button" className="tdash-btn-ghost self-start" onClick={() => rec.studentRecordPdf(s._id).catch((x) => setErr(friendlyError(x)))}><FileDown className="w-4 h-4" /> Record (PDF)</button>
          </div>
          <div className="feham-card p-4">
            <h4 className="font-semibold mb-2 text-[#1e2f4d]">Timeline</h4>
            {data.timeline.length === 0 ? <p className="text-sm text-gray-500">Nothing recorded yet.</p> : (
              <ol className="rec-timeline">
                {data.timeline.map((i, k) => (
                  <li key={k}>
                    <span className="text-xs text-gray-500 whitespace-nowrap">{fmtDate(i.at)}</span>
                    <span><Badge type={i.kind} /> <span className="text-sm">{i.detail}</span>{(i.remarks || i.by) && <span className="block text-xs text-gray-500">{[i.remarks, i.by && `by ${i.by}`].filter(Boolean).join(' · ')}</span>}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="feham-card p-4">
            <h4 className="font-semibold mb-2 text-[#1e2f4d]">Courses ({data.courses.length})</h4>
            <DataTable rowKey="enrollmentId" rows={data.courses} empty={<EmptyState title="No courses yet" />} columns={[
              { key: 'c', label: 'Course', render: (c) => <span>{c.code} {c.title}</span> },
              { key: 's', label: 'Semester', render: (c) => c.semester },
              { key: 'h', label: 'Credits', render: (c) => c.creditHours ?? '—' },
              { key: 'st', label: 'Status', render: (c) => c.status },
              { key: 'd', label: 'Enrolled', render: (c) => fmtDate(c.enrolledAt) },
            ]} />
          </div>
          {canManage && s.standing !== 'Graduated' && (
            <form className="feham-card p-4 flex flex-wrap gap-2 items-end" onSubmit={saveStanding}>
              <h4 className="font-semibold w-full text-[#1e2f4d]">Change academic standing</h4>
              <label className="text-xs">New standing<select className="feham-field !w-40" value={standing.academicStatus} onChange={(e) => setStanding({ ...standing, academicStatus: e.target.value })}>{['Active', 'Withdrawn', 'Suspended'].filter((x) => x !== s.standing).map((x) => <option key={x} value={x}>{x === 'Active' ? 'Active (reinstate)' : x}</option>)}</select></label>
              <label className="text-xs flex-1 min-w-[12rem]">Reason (required)<input className="feham-field" required minLength={3} maxLength={500} value={standing.remarks} onChange={(e) => setStanding({ ...standing, remarks: e.target.value })} /></label>
              <button type="submit" className="tdash-btn-primary" disabled={busy}>Save</button>
            </form>
          )}
        </div>
      )}
    </>
  );
}

export default function AdminRecordsPage() {
  const { can } = useAuth();
  const { toast, flash } = useFlash();
  const canManage = can('admin.students.manage');
  const [tab, setTab] = useState('register');
  const [lookups, setLookups] = useState(null);
  const [err, setErr] = useState('');
  const [studentId, setStudentId] = useState(null);
  useEffect(() => { academic.fetchLookups().then(setLookups).catch((e) => setErr(friendlyError(e))); }, []);
  const openStudent = (id) => { setStudentId(id); setTab('student'); };
  const tabs = [['register', 'Records register'], ...(canManage ? [['promotion', 'Promotion & graduation']] : []), ['student', 'Student record']];
  return (
    <AcademicShell>
      <PageHead title="Student Records" subtitle="Admissions, enrollments, promotions, semester changes, standing and graduation." actions={<ScrollText className="w-6 h-6 text-[#2ebfb0]" />} />
      <Toast message={toast} />
      <div className="feham-tabs mb-4" role="tablist">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <ErrorState message={err} />
      {!lookups ? !err && <LoadingState /> : (
        <>
          {tab === 'register' && <Register lookups={lookups} openStudent={openStudent} />}
          {tab === 'promotion' && canManage && <Promotion lookups={lookups} flash={flash} openStudent={openStudent} />}
          {tab === 'student' && <StudentFile lookups={lookups} id={studentId} setId={setStudentId} canManage={canManage} flash={flash} />}
        </>
      )}
    </AcademicShell>
  );
}
