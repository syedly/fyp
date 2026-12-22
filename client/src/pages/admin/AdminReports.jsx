/** Reports: department, teacher and student summaries (attendance, results, fees) with CSV / PDF export. */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { AcademicShell, DataTable, Modal, PageHead } from '../../components/admin/AcademicUI';
import { ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';

const pctCell = (v, warn) => (v == null ? '—' : <span className={warn && v < warn ? 'text-red-700 font-semibold' : ''}>{v}%</span>);

function StudentDetail({ id, onClose }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { ums.studentReport(id).then(setD).catch((e) => setErr(friendlyError(e))); }, [id]);
  return (
    <Modal title={d?.student?.name || 'Student'} subtitle={d ? `${d.student.email} · ${d.program?.name || ''}` : ''} onClose={onClose} wide>
      <ErrorState message={err} />
      {!d ? <LoadingState /> : (
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-3 gap-3">
            <div className="tdash-card"><p className="text-xs text-gray-500">CGPA</p><p className="text-xl font-bold">{d.transcript?.cgpa ?? '—'}</p></div>
            <div className="tdash-card"><p className="text-xs text-gray-500">Credits earned</p><p className="text-xl font-bold">{d.transcript?.creditsEarned ?? 0}</p></div>
            <div className="tdash-card"><p className="text-xs text-gray-500">Fees outstanding</p><p className="text-xl font-bold">{ums.rs(d.fees?.totals?.outstanding)}</p></div>
          </div>
          <div>
            <h3 className="font-semibold mb-1">Attendance (threshold {d.threshold}%)</h3>
            <table className="w-full"><thead><tr className="text-left text-gray-500 border-b"><th className="py-1">Course</th><th>Held</th><th>Attended</th><th>%</th></tr></thead>
              <tbody>{d.attendance.map((a, i) => <tr key={i} className="border-b"><td className="py-1">{a.code} {a.title}</td><td>{a.held}</td><td>{a.attended}</td><td>{pctCell(a.percent, d.threshold)}</td></tr>)}</tbody></table>
          </div>
          <div>
            <h3 className="font-semibold mb-1">Results</h3>
            {(d.transcript?.semesters || []).length === 0 ? <p className="text-gray-500">No published results.</p> : d.transcript.semesters.map((s) => (
              <p key={s.semesterId} className="text-gray-700">{s.name}: GPA {s.gpa ?? '—'} · {s.courses.map((c) => `${c.code} ${c.grade}`).join(', ')}</p>
            ))}
          </div>
          <div>
            <h3 className="font-semibold mb-1">Fee vouchers</h3>
            {d.fees.vouchers.length === 0 ? <p className="text-gray-500">None.</p> : d.fees.vouchers.map((v) => <p key={v._id}>{v.voucherNo} · {v.title} · {ums.rs(v.outstanding)} due · {v.displayStatus}</p>)}
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function AdminReportsPage() {
  const [params, setParams] = useSearchParams();
  const kind = ['departments', 'teachers', 'students'].includes(params.get('view')) ? params.get('view') : 'departments';
  const [filters, setFilters] = useState({ departmentId: '', programId: '' });
  const [opts, setOpts] = useState({ departments: [], programs: [] });
  const [data, setData] = useState(null);
  const [detail, setDetail] = useState(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const p = kind === 'students' ? filters : {};
  // Only the latest request may set the table: switching tabs quickly must not show an older tab's rows.
  const load = useCallback(() => {
    let current = true;
    setData(null);
    setErr('');
    ums.report(kind, kind === 'students' ? filters : {})
      .then((d) => { if (current) setData(d); })
      .catch((e) => { if (current) setErr(friendlyError(e)); });
    return () => { current = false; };
  }, [kind, filters]);
  useEffect(() => load(), [load]);
  useEffect(() => { ums.reportFilters().then(setOpts).catch(() => {}); }, []);
  const download = (format) => ums.downloadReport(kind, format, p).catch((e) => setErr(friendlyError(e)));

  const cols = {
    departments: [
      { key: 'name', label: 'Department', render: (d) => `${d.name}${d.code ? ` (${d.code})` : ''}` },
      { key: 'students', label: 'Students' }, { key: 'teachers', label: 'Teachers' }, { key: 'offerings', label: 'Offerings' },
      { key: 'attendancePercent', label: 'Attendance', render: (d) => pctCell(d.attendancePercent, 75) },
      { key: 'passRate', label: 'Pass rate', render: (d) => pctCell(d.passRate) },
      { key: 'avgGradePoints', label: 'Avg GP', render: (d) => d.avgGradePoints ?? '—' },
      { key: 'feesPaid', label: 'Fees paid', render: (d) => ums.rs(d.feesPaid) },
      { key: 'feesOutstanding', label: 'Outstanding', render: (d) => <span className={d.feesOutstanding ? 'text-red-700' : ''}>{ums.rs(d.feesOutstanding)}</span> },
    ],
    teachers: [
      { key: 'name', label: 'Teacher', render: (x) => <span>{x.name}<span className="block text-xs text-gray-500">{x.email}</span></span> },
      { key: 'offerings', label: 'Offerings' }, { key: 'students', label: 'Students' }, { key: 'sessionsHeld', label: 'Sessions' },
      { key: 'attendancePercent', label: 'Attendance', render: (x) => pctCell(x.attendancePercent, 75) },
      { key: 'exams', label: 'Exams' }, { key: 'marksPending', label: 'Marks pending', render: (x) => <span className={x.marksPending ? 'text-amber-700 font-semibold' : ''}>{x.marksPending}</span> },
      { key: 'passRate', label: 'Pass rate', render: (x) => pctCell(x.passRate) },
    ],
    students: [
      { key: 'name', label: 'Student', render: (x) => <span>{x.name}<span className="block text-xs text-gray-500">{x.email}</span></span> },
      { key: 'program', label: 'Program' }, { key: 'currentCourses', label: 'Courses' },
      { key: 'attendancePercent', label: 'Attendance', render: (x) => pctCell(x.attendancePercent, data?.threshold) },
      { key: 'shortCourses', label: 'Short in', render: (x) => <span className={x.shortCourses ? 'text-red-700 font-semibold' : ''}>{x.shortCourses}</span> },
      { key: 'cgpa', label: 'CGPA', render: (x) => x.cgpa ?? '—' }, { key: 'creditsEarned', label: 'Credits' },
      { key: 'feesOutstanding', label: 'Fees due', render: (x) => <span className={x.overdueVouchers ? 'text-red-700 font-semibold' : ''}>{ums.rs(x.feesOutstanding)}</span> },
      { key: 'open', label: '', render: (x) => <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setDetail(x._id)}>Details</button> },
    ],
  };
  const rows = (data?.items || []).filter((r) => !q || `${r.name} ${r.email || ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <AcademicShell>
      <PageHead title="Reports & Analytics" subtitle={opts.scoped ? 'Your department only.' : 'Attendance, results and fees across the university.'}
        actions={<>
          <button type="button" className="tdash-btn-ghost" onClick={() => download('xlsx')}><FileSpreadsheet className="w-4 h-4" /> Excel</button>
          <button type="button" className="tdash-btn-ghost" onClick={() => download('csv')}><FileSpreadsheet className="w-4 h-4" /> CSV</button>
          <button type="button" className="tdash-btn-primary" onClick={() => download('pdf')}><FileDown className="w-4 h-4" /> PDF</button>
        </>} />
      <div className="feham-tabs mb-4" role="tablist">
        {[['departments', 'Departments'], ['teachers', 'Teachers'], ['students', 'Students']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={kind === k} className="feham-tab" onClick={() => setParams((p) => { const n = new URLSearchParams(p); if (k === 'departments') n.delete('view'); else n.set('view', k); return n; })}>{l}</button>)}
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        <input className="feham-field max-w-xs" placeholder="Filter by name" value={q} onChange={(e) => setQ(e.target.value)} />
        {kind === 'students' && <>
          <select className="feham-field max-w-[14rem]" value={filters.departmentId} onChange={(e) => setFilters({ departmentId: e.target.value, programId: '' })} aria-label="Department"><option value="">All departments</option>{opts.departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}</select>
          <select className="feham-field max-w-[14rem]" value={filters.programId} onChange={(e) => setFilters((f) => ({ ...f, programId: e.target.value }))} aria-label="Program"><option value="">All programs</option>{opts.programs.filter((pr) => !filters.departmentId || String(pr.departmentId) === filters.departmentId).map((pr) => <option key={pr._id} value={pr._id}>{pr.name}</option>)}</select>
        </>}
      </div>
      <ErrorState message={err} onRetry={load} />
      <DataTable columns={cols[kind]} rows={rows} loading={!data && !err} />
      {detail && <StudentDetail id={detail} onClose={() => setDetail(null)} />}
    </AcademicShell>
  );
}
