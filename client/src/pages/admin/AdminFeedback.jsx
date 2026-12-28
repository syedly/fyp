/**
 * Admin: course feedback, teacher by teacher (all offerings, or the coordinator's department, decided by the
 * server). Staff with System Settings — Edit can open / close feedback and set the minimum responses.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { AcademicShell, EmptyState, ErrorState, LoadingState, PageHead, Pager, StructureFilters, Toast, Toolbar, useFlash } from '../../components/admin/AcademicUI';
import { Bars } from '../CourseFeedback';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../lib/academicStore';
import * as ins from '../../lib/insightStore';
import { friendlyError } from '../../lib/api';

const PAGE_SIZE = 15;

export default function AdminFeedbackPage() {
  const { can } = useAuth();
  const canEdit = can('admin.settings.edit');
  const [lookups, setLookups] = useState({});
  const [where, setWhere] = useState({ facultyId: '', departmentId: '', programId: '' });
  const [sort, setSort] = useState('high');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [saving, setSaving] = useState(false);
  const { toast, flash } = useFlash();
  const req = useRef(0);

  useEffect(() => { api.fetchLookups().then(setLookups).catch(() => {}); }, []);
  useEffect(() => { const id = window.setTimeout(() => { setQ(search.trim()); setPage(1); }, 300); return () => window.clearTimeout(id); }, [search]);

  const load = useCallback(() => {
    const n = ++req.current;
    setLoading(true); setErr('');
    ins.adminFeedback({ ...where, sort, q, page, limit: PAGE_SIZE })
      .then((d) => { if (n !== req.current) return; setData(d); if (page > d.pages) setPage(d.pages); })
      .catch((e) => { if (n === req.current) setErr(friendlyError(e)); })
      .finally(() => { if (n === req.current) setLoading(false); });
  }, [where, sort, q, page]);
  useEffect(() => { load(); }, [load]);

  async function save(change) {
    setSaving(true);
    try { const p = await ins.feedbackSettings(change); setData((d) => ({ ...d, ...p })); flash(`Course feedback is ${p.open ? 'open' : 'closed'}; results show after ${p.minResponses} responses.`); } catch (e) { flash(friendlyError(e)); } finally { setSaving(false); }
  }

  return (
    <AcademicShell>
      <PageHead
        title="Course Feedback"
        subtitle="Anonymous end-of-course feedback from students, teacher by teacher. A class's results count only once enough students answered."
        actions={data && canEdit && (
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-xs font-semibold flex items-center gap-1">Min. responses
              <select className="feham-field !w-auto" value={data.minResponses} disabled={saving} onChange={(e) => save({ minResponses: Number(e.target.value) })}>
                {[1, 2, 3, 5, 8, 10].map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <button type="button" className={data.open ? 'tdash-btn-ghost' : 'feham-btn'} disabled={saving} onClick={() => save({ open: !data.open })}>
              {data.open ? 'Close feedback' : 'Open feedback'}
            </button>
          </div>
        )}
      />
      <Toast message={toast} />
      {data && (
        <div className="gpa-hero mb-3">
          <div className="gpa-figure"><p>Feedback is</p><p className="gpa-big">{data.open ? 'Open' : 'Closed'}</p></div>
          <div className="gpa-figure"><p>Responses</p><p className="gpa-big">{data.totals.responses}</p></div>
          <div className="gpa-figure"><p>Response rate</p><p className="gpa-big">{data.totals.responseRate}%</p></div>
          <div className="gpa-figure"><p>Teachers</p><p className="gpa-big">{data.totals.teachers}</p></div>
        </div>
      )}
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search teacher…"
        filters={(
          <>
            <StructureFilters lookups={lookups} value={where} onChange={(v) => { setWhere(v); setPage(1); }} programLabel={(p) => p.code || p.name} />
            <select className="feham-field !w-auto" aria-label="Sort" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
              <option value="high">Highest score first</option>
              <option value="low">Lowest score first</option>
            </select>
          </>
        )}
      />
      <ErrorState message={err} onRetry={load} />
      {!data ? !err && <LoadingState /> : data.teachers.length === 0 ? (
        <EmptyState title="No teachers here">No taught class matches these filters.</EmptyState>
      ) : (
        <div className={`tdash-card afac-table-card acad-table-wrap overflow-x-auto p-0 ${loading ? 'is-refreshing' : ''}`}>
          <table className="afac-table w-full risk-table">
            <thead><tr><th>Teacher</th><th>Classes</th><th>Responses</th><th>Score</th><th aria-label="Details" /></tr></thead>
            <tbody>
              {data.teachers.map((t) => {
                const isOpen = open === String(t.teacher._id);
                return [
                  <tr key={t.teacher._id}>
                    <td><p className="font-semibold">{t.teacher.name}</p><p className="text-xs text-gray-500">{t.teacher.email}</p></td>
                    <td>{t.offerings.length}<span className="block text-xs text-gray-500">{t.offerings.map((o) => o.offering.code).join(', ')}</span></td>
                    <td>{t.responses} / {t.enrolled}<span className="block text-xs text-gray-500">{t.responseRate}% answered</span></td>
                    <td className="font-semibold">{t.score === null ? <span className="text-gray-500 font-normal"><Lock className="w-3.5 h-3.5 inline" /> Not enough yet</span> : `${t.score.toFixed(2)} / 5`}</td>
                    <td><button type="button" className="tdash-btn-ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : String(t.teacher._id))}>{isOpen ? 'Hide' : 'Details'}</button></td>
                  </tr>,
                  isOpen && (
                    <tr key={`${t.teacher._id}-d`} className="bg-slate-50">
                      <td colSpan={5}>
                        <div className="risk-grid">
                          {t.offerings.map((o) => (
                            <div key={o.offering._id} className="feham-card p-3 grid gap-2 content-start">
                              <p className="font-semibold text-sm">{o.offering.code} {o.offering.title} <span className="text-xs text-gray-500 font-normal">{o.offering.section} · {o.count}/{o.enrolled} answered</span></p>
                              {o.locked ? <p className="text-xs text-gray-500"><Lock className="w-3.5 h-3.5 inline" /> Hidden until {data.minResponses} responses.</p> : <Bars questions={data.questions} averages={o.averages} />}
                            </div>
                          ))}
                          {t.comments.length > 0 && (
                            <div className="feham-card p-3 grid gap-1.5 content-start">
                              <p className="font-semibold text-sm">Comments</p>
                              {t.comments.map((c, i) => <p key={i} className="fb-comment">{c}</p>)}
                            </div>
                          )}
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
