/**
 * Admin: at-risk students across the university (or the coordinator's own department, decided by the server),
 * filtered by faculty → department → program, level and search, with per-course reasons and an in-app warning.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing } from 'lucide-react';
import { AcademicShell, EmptyState, ErrorState, LoadingState, PageHead, Pager, StructureFilters, Toast, Toolbar, useFlash } from '../../components/admin/AcademicUI';
import { RiskBadge, Reasons } from '../AcademicStanding';
import * as api from '../../lib/academicStore';
import * as ins from '../../lib/insightStore';
import { friendlyError } from '../../lib/api';

const PAGE_SIZE = 20;

export default function AdminAtRiskPage() {
  const [lookups, setLookups] = useState({});
  const [where, setWhere] = useState({ facultyId: '', departmentId: '', programId: '' });
  const [level, setLevel] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const { toast, flash } = useFlash();
  const req = useRef(0);

  useEffect(() => { api.fetchLookups().then(setLookups).catch(() => {}); }, []);
  useEffect(() => { const id = window.setTimeout(() => { setQ(search.trim()); setPage(1); }, 300); return () => window.clearTimeout(id); }, [search]);

  const load = useCallback(() => {
    const n = ++req.current;
    setLoading(true); setErr('');
    ins.adminWatch({ ...where, level, q, page, limit: PAGE_SIZE })
      .then((d) => { if (n !== req.current) return; setData(d); if (page > d.pages) setPage(d.pages); })
      .catch((e) => { if (n === req.current) setErr(friendlyError(e)); })
      .finally(() => { if (n === req.current) setLoading(false); });
  }, [where, level, q, page]);
  useEffect(() => { load(); }, [load]);

  async function warnCourse(studentId, offeringId) {
    setBusy(`${studentId}|${offeringId}`);
    try {
      const r = await ins.sendWarnings(offeringId, [studentId]);
      flash(r.sent ? 'Warning sent to the student.' : r.alreadyWarnedToday ? 'Already warned today for this course.' : 'This course is no longer flagged.');
    } catch (e) { flash(friendlyError(e)); } finally { setBusy(''); }
  }

  const levelTabs = [['', 'Flagged'], ['High', 'At risk'], ['Watch', 'Watch'], ['OK', 'On track']];
  return (
    <AcademicShell>
      <PageHead title="At-Risk Students" subtitle="Early warning from attendance, missed assignments and scores in live courses. Open a student to see why, and send an in-app warning." />
      <Toast message={toast} />
      {data && (
        <div className="risk-counts mb-3">
          {ins.RISK_LEVELS.map((l) => <span key={l} className={`risk-count ${ins.RISK_STYLE[l]}`}><strong>{data.counts[l]}</strong> {ins.RISK_LABEL[l]}</span>)}
          <span className="risk-count">{data.offerings} live course offerings · attendance under {data.policy.threshold}% or average under {data.passing}% is serious</span>
        </div>
      )}
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search name, roll number or email…"
        filters={(
          <>
            <StructureFilters lookups={lookups} value={where} onChange={(v) => { setWhere(v); setPage(1); }} programLabel={(p) => p.code || p.name} />
            <div className="feham-tabs" role="tablist" aria-label="Level">
              {levelTabs.map(([k, l]) => (
                <button key={k || 'flagged'} type="button" role="tab" aria-selected={level === k} className="feham-tab" onClick={() => { setLevel(k); setPage(1); }}>{l}</button>
              ))}
            </div>
          </>
        )}
      />
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : data.students.length === 0 ? (
        <EmptyState title="No students here">{level === 'OK' ? 'Nobody matches these filters.' : 'No student in these filters is flagged right now.'}</EmptyState>
      ) : (
        <div className={`tdash-card afac-table-card acad-table-wrap overflow-x-auto p-0 ${loading ? 'is-refreshing' : ''}`}>
          <table className="afac-table w-full risk-table">
            <thead><tr><th>Student</th><th>Program · Section</th><th>Flagged courses</th><th>Level</th><th aria-label="Details" /></tr></thead>
            <tbody>
              {data.students.map((s) => {
                const isOpen = open === String(s.student._id);
                return [
                  <tr key={s.student._id}>
                    <td><p className="font-semibold">{s.student.name}</p><p className="text-xs text-gray-500">{s.student.rollNumber} · {s.student.email}</p></td>
                    <td>{s.student.program} · {s.student.section}</td>
                    <td>{s.courses.length} of {s.totalCourses}{s.courses[0] && <span className="block text-xs text-gray-500">{s.courses.map((c) => c.offering.code).join(', ')}</span>}</td>
                    <td><RiskBadge level={s.level} /></td>
                    <td>{s.courses.length > 0 && <button type="button" className="tdash-btn-ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : String(s.student._id))}>{isOpen ? 'Hide' : 'Why?'}</button>}</td>
                  </tr>,
                  isOpen && (
                    <tr key={`${s.student._id}-why`} className="bg-slate-50">
                      <td colSpan={5}>
                        <div className="risk-grid">
                          {s.courses.map((c) => (
                            <div key={c.offering._id} className={`feham-card p-3 risk-card ${ins.RISK_STYLE[c.level]}`}>
                              <div className="flex justify-between gap-2"><p className="font-semibold text-sm">{c.offering.code} {c.offering.title}</p><RiskBadge level={c.level} /></div>
                              <p className="text-xs text-gray-500">{c.offering.teacher?.name || 'No teacher'} · attendance {ins.pct(c.attendance.percent)} · work {c.coursework.due ? `${c.coursework.submitted}/${c.coursework.due}` : '—'} · average {ins.pct(c.average)}</p>
                              <Reasons reasons={c.reasons} />
                              <button type="button" className="feham-btn self-start" disabled={busy === `${s.student._id}|${c.offering._id}`} onClick={() => warnCourse(s.student._id, c.offering._id)}>
                                <BellRing className="w-4 h-4" /> Send warning
                              </button>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pages={data.pages} total={data.total} limit={data.limit} onPage={setPage} disabled={loading} />}
    </AcademicShell>
  );
}
