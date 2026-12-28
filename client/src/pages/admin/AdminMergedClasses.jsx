/**
 * Admin: Merged Classes (cross-listed / combined course sections).
 * List → "New merged class": term → first offering → more offerings (searchable, with compatibility notes) →
 * live validation, student count and program breakdown → confirm. Detail page: offerings, students (filters),
 * history, edit (title, add/remove offerings) and unmerge. The server validates every rule again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, Combine, Info, Layers, Plus, Search, Split, Trash2, Users,
} from 'lucide-react';
import {
  AcademicShell, PageHead, Toast, useFlash, Modal, ErrorState, EmptyState,
} from '../../components/admin/AcademicUI';
import { LoadingState, formatDate } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../lib/mergedClassStore';

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function CombinedBadge({ code, title = 'Combined class' }) {
  return <span className="mrg-badge" title={title}><Combine className="w-3 h-3" aria-hidden="true" /> Combined{code ? ` · ${code}` : ''}</span>;
}

function Problems({ items, tone }) {
  if (!items?.length) return null;
  return (
    <ul className={`mrg-notes ${tone === 'error' ? 'is-error' : 'is-warn'}`} role={tone === 'error' ? 'alert' : 'status'}>
      {items.map((p) => (
        <li key={`${p.code}${p.message}`}>
          {tone === 'error' ? <AlertTriangle className="w-4 h-4" aria-hidden="true" /> : <Info className="w-4 h-4" aria-hidden="true" />}
          <span>{p.message}</span>
        </li>
      ))}
    </ul>
  );
}

function Breakdown({ rows }) {
  if (!rows?.length) return null;
  return (
    <div className="overflow-x-auto">
    <table className="afac-table w-full mrg-breakdown">
      <thead><tr><th>Program</th><th>Department</th><th>Sections</th><th className="tasg-num">Students</th></tr></thead>
      <tbody>
        {rows.map((b) => (
          <tr key={b.program?.code || 'none'}>
            <td><strong>{b.program?.code || '—'}</strong> <span className="tdash-muted text-xs">{b.program?.name}</span></td>
            <td>{b.department?.name || '—'}</td>
            <td>{b.sections.join(', ') || '—'}</td>
            <td className="tasg-num">{b.students}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

function OfferingRow({ o, checked, disabled, onToggle, first }) {
  return (
    <li className={`mrg-off ${checked ? 'is-on' : ''} ${o.issues?.length ? 'has-issues' : ''}`}>
      <label>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} aria-label={`${o.code} ${api.groupLabel(o)}`} />
        <span className="mrg-off-main">
          <span className="mrg-off-title"><span className="tasg-code">{o.code}</span> {o.title} {first && <span className="mrg-first">First</span>}</span>
          <span className="tdash-muted text-xs">
            {api.groupLabel(o)} · {o.department?.name || '—'}{o.semesterNumber ? ` · semester ${o.semesterNumber}` : ''} · {o.teacher?.name || 'No teacher'} · {api.creditText(o)} CH · {o.students} students
          </span>
          <span className="tdash-muted text-xs">{api.scheduleText(o.schedule)}</span>
          {o.issues?.length > 0 && <span className="mrg-issues">{o.issues.join(' · ')}</span>}
          {o.mergedClassId && !o.issues?.length && <CombinedBadge />}
        </span>
      </label>
    </li>
  );
}

/** Searchable offering picker of one term. `chosen` = ordered ids (first = base). */
function OfferingPicker({ semesterId, chosen, setChosen, exclude = [], mergeId = null }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const req = useRef(0);
  const base = chosen[0] || '';
  useEffect(() => {
    if (!semesterId) { setData(null); return; }
    const id = ++req.current;
    setErr('');
    api.fetchOfferings({ semesterId, q: query, baseOfferingId: base })
      .then((d) => { if (id === req.current) setData(d); })
      .catch((e) => { if (id === req.current) setErr(e.message); });
  }, [semesterId, query, base]);
  const items = useMemo(() => {
    const list = [...(data?.base ? [data.base] : []), ...(data?.items || [])];
    // Offerings already in another merged class stay listed (with a note) so the office can see why.
    return list.filter((o) => !exclude.includes(String(o._id)) && (!mergeId || o.mergedClassId !== mergeId || String(o._id) === String(base)));
  }, [data, exclude, mergeId, base]);
  const toggle = (id) => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  return (
    <div className="mrg-picker">
      <div className="afac-search mrg-search">
        <Search className="w-4 h-4" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search course, program, section, teacher…" aria-label="Search offerings" />
      </div>
      <ErrorState message={err} />
      {!data ? !err && <LoadingState text="Loading offerings…" /> : items.length === 0 ? (
        <p className="tdash-muted text-sm">No offerings match.</p>
      ) : (
        <ul className="mrg-off-list" aria-label="Course offerings">
          {items.map((o) => (
            <OfferingRow key={o._id} o={o} first={String(o._id) === String(base)} checked={chosen.includes(String(o._id))} onToggle={() => toggle(String(o._id))} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Live validation of a set of offerings, plus co-teaching / equivalence exceptions. */
function usePreview(ids, extra) {
  const [state, setState] = useState({ data: null, loading: false, error: '' });
  const req = useRef(0);
  const key = JSON.stringify([ids, extra]);
  useEffect(() => {
    if (ids.length < 1) { setState({ data: null, loading: false, error: '' }); return undefined; }
    const id = ++req.current;
    setState((s) => ({ ...s, loading: true, error: '' }));
    const t = window.setTimeout(() => {
      api.preview({ offeringIds: ids, ...extra })
        .then((d) => { if (id === req.current) setState({ data: d, loading: false, error: '' }); })
        .catch((e) => { if (id === req.current) setState({ data: null, loading: false, error: e.message }); });
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function Exceptions({ preview, canCoTeach, co, setCo, eq, setEq }) {
  const codes = new Set([...(preview?.problems || []), ...(preview?.warnings || [])].map((p) => p.code));
  const needsCo = codes.has('TEACHER_MISMATCH') || codes.has('COTEACH_REASON') || codes.has('COTEACH_PERMISSION') || codes.has('CO_TEACHING');
  const needsEq = codes.has('CONTENT_MISMATCH') || codes.has('EQUIVALENCE_CONFIRMED');
  if (!needsCo && !needsEq) return null;
  return (
    <div className="mrg-exceptions">
      {needsCo && (
        <fieldset>
          <legend>Co-teaching exception</legend>
          {canCoTeach ? (
            <>
              <label className="mrg-check"><input type="checkbox" checked={co.approved} onChange={(e) => setCo({ ...co, approved: e.target.checked })} /> Approve different teachers co-teaching this class</label>
              {co.approved && <input className="feham-field w-full" maxLength={300} placeholder="Reason (kept on the class record)" value={co.reason} onChange={(e) => setCo({ ...co, reason: e.target.value })} />}
            </>
          ) : <p className="tdash-muted text-xs">Only staff with “Merged Classes — Approve Co-teaching” can approve different teachers. Assign the same teacher first.</p>}
        </fieldset>
      )}
      {needsEq && (
        <fieldset>
          <legend>Equivalent content</legend>
          <label className="mrg-check"><input type="checkbox" checked={eq.confirmed} onChange={(e) => setEq({ ...eq, confirmed: e.target.checked })} /> These courses cover the same content</label>
          {eq.confirmed && <input className="feham-field w-full" maxLength={300} placeholder="Why they are equivalent" value={eq.reason} onChange={(e) => setEq({ ...eq, reason: e.target.value })} />}
        </fieldset>
      )}
    </div>
  );
}

function PreviewPanel({ state }) {
  const { data, loading, error } = state;
  if (error) return <ErrorState message={error} />;
  if (!data) return loading ? <LoadingState text="Checking…" /> : null;
  return (
    <div className="mrg-preview" aria-live="polite">
      <div className="mrg-preview-head">
        {data.ok ? <span className="mrg-ok"><CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Ready to merge</span>
          : <span className="mrg-bad"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> Cannot merge yet</span>}
        <span className="mrg-count"><Users className="w-4 h-4" aria-hidden="true" /> <strong>{data.totalStudents}</strong> students</span>
        {loading && <span className="tdash-muted text-xs">checking…</span>}
      </div>
      <Problems items={data.problems} tone="error" />
      <Problems items={data.warnings} tone="warn" />
      {data.offerings?.length > 0 && (
        <dl className="mrg-facts">
          <div><dt>Teacher</dt><dd>{data.teachers.map((t) => t.name).join(', ') || '—'}</dd></div>
          <div><dt>Shared slot</dt><dd>{api.scheduleText(data.schedule)}</dd></div>
          <div><dt>Sections</dt><dd>{data.label}</dd></div>
          <div><dt>Credit hours</dt><dd>{[...new Set(data.offerings.map((o) => api.creditText(o)))].join(' / ')} each</dd></div>
        </dl>
      )}
      <Breakdown rows={data.breakdown} />
    </div>
  );
}

function CreateModal({ opts, onClose, onCreated }) {
  const [semesterId, setSemesterId] = useState(() => (opts.semesters.find((s) => s.status === 'Active') || opts.semesters[0])?._id || '');
  const [chosen, setChosen] = useState([]);
  const [title, setTitle] = useState('');
  const [co, setCo] = useState({ approved: false, reason: '' });
  const [eq, setEq] = useState({ confirmed: false, reason: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const extra = useMemo(() => ({ ...(co.approved ? { coTeaching: co } : {}), ...(eq.confirmed ? { equivalence: eq } : {}) }), [co, eq]);
  const state = usePreview(chosen.length >= 2 ? chosen : [], extra);
  const term = opts.semesters.find((s) => String(s._id) === String(semesterId));

  async function submit(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try {
      const res = await api.createMerge({ offeringIds: chosen, title: title.trim() || undefined, ...extra });
      onCreated(res.item);
    } catch (e2) {
      setErr(e2.message);
    } finally { setSaving(false); }
  }

  return (
    <Modal title="New merged class" subtitle="Teach several sections of the same course together. Every student keeps their own enrollment, attendance and marks." onClose={onClose} wide>
      <form onSubmit={submit} className="mrg-create">
        <div className="mrg-steps">
          <label className="mrg-step">
            <span>1 · Session</span>
            <select className="feham-field" value={semesterId} onChange={(e) => { setSemesterId(e.target.value); setChosen([]); }}>
              {opts.semesters.map((s) => <option key={s._id} value={s._id}>{s.session?.name && s.session.name !== s.name ? `${s.session.name} · ` : ''}{s.name}{s.status === 'Active' ? ' (active)' : ''}</option>)}
            </select>
          </label>
          <div className="mrg-step">
            <span>2 · Choose the first offering, then the offerings to merge with it</span>
            <OfferingPicker semesterId={semesterId} chosen={chosen} setChosen={setChosen} />
          </div>
        </div>
        <aside className="mrg-side">
          <h3 className="mrg-side-title"><Layers className="w-4 h-4" aria-hidden="true" /> 3 · Review {term ? `· ${term.name}` : ''}</h3>
          {chosen.length < 2 ? <p className="tdash-muted text-sm">Choose at least two offerings. Notes beside each offering show what does not match the first one.</p> : (
            <>
              <PreviewPanel state={state} />
              <Exceptions preview={state.data} canCoTeach={opts.canCoTeach} co={co} setCo={setCo} eq={eq} setEq={setEq} />
              <label className="mrg-step">
                <span>Title (optional)</span>
                <input className="feham-field w-full" maxLength={160} placeholder="e.g. Data Structures — BSCS + BSIT" value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </>
          )}
          {err && <p className="feham-alert feham-alert-error" role="alert">{err}</p>}
          <footer className="afac-modal-foot">
            <button type="button" className="tdash-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="tdash-btn-primary" disabled={saving || !state.data?.ok || chosen.length < 2}>
              <Combine className="w-4 h-4" aria-hidden="true" /> {saving ? 'Merging…' : 'Confirm merge'}
            </button>
          </footer>
        </aside>
      </form>
    </Modal>
  );
}

export default function AdminMergedClassesPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const { toast, flash } = useFlash();
  const [opts, setOpts] = useState(null);
  const [optsErr, setOptsErr] = useState('');
  const [filters, setFilters] = useState({ semesterId: '', status: 'Active', q: '' });
  const query = useDebounced(filters.q);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const canManage = can('admin.merged.manage');

  useEffect(() => { api.fetchOptions().then(setOpts).catch((e) => setOptsErr(e.message)); }, []);
  const load = useCallback(() => {
    setErr('');
    api.fetchList({ semesterId: filters.semesterId, status: filters.status, q: query }).then((d) => setRows(d.items)).catch((e) => setErr(e.message));
  }, [filters.semesterId, filters.status, query]);
  useEffect(() => { load(); }, [load]);

  return (
    <AcademicShell>
      <PageHead
        title="Merged Classes"
        subtitle="Cross-listed classes: sections of the same course taught together, with one teacher, one timetable slot and one room. Records stay with each student's own course."
        actions={canManage && <button type="button" className="tdash-btn-primary" onClick={() => setCreating(true)} disabled={!opts}><Plus className="w-4 h-4" aria-hidden="true" /> New merged class</button>}
      />
      <Toast message={toast} />
      <ErrorState message={optsErr} />
      <div className="afac-toolbar acad-toolbar">
        <div className="afac-search">
          <Search className="w-4 h-4" aria-hidden="true" />
          <input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Search code, title, sections, teacher…" aria-label="Search merged classes" />
        </div>
        <div className="acad-filters">
          <select className="feham-field" value={filters.semesterId} onChange={(e) => setFilters({ ...filters, semesterId: e.target.value })} aria-label="Term">
            <option value="">All sessions</option>
            {(opts?.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
          <select className="feham-field" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Status">
            <option value="Active">Combined (active)</option>
            <option value="Dissolved">Unmerged</option>
            <option value="">All</option>
          </select>
        </div>
      </div>
      <ErrorState message={err} onRetry={load} />
      {!rows ? !err && <LoadingState /> : rows.length === 0 ? (
        <EmptyState title="No merged classes">{canManage ? 'Use “New merged class” to combine sections of the same course.' : 'Merged classes created by the academic office appear here.'}</EmptyState>
      ) : (
        <div className="tdash-card afac-table-card overflow-x-auto p-0">
          <table className="afac-table w-full mrg-table">
            <thead>
              <tr><th>Class</th><th>Programs · sections</th><th>Teacher</th><th className="tasg-num">Students</th><th className="tasg-num">CH</th><th>Status</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id} onClick={() => navigate(`/admin/merged-classes/${r._id}`)} className="is-clickable">
                  <td>
                    <span className="tasg-code">{r.mergedClassCode}</span>
                    <Link to={`/admin/merged-classes/${r._id}`} className="tasg-link" onClick={(e) => e.stopPropagation()}>{r.title}</Link>
                    <span className="tdash-muted text-xs block">{r.course} · {r.term}</span>
                  </td>
                  <td>{r.programs.join(' + ') || '—'}<span className="tdash-muted text-xs block">{r.label}</span></td>
                  <td>{r.teachers.join(', ') || '—'}</td>
                  <td className="tasg-num">{r.students}</td>
                  <td className="tasg-num">{r.creditHours ?? '—'}</td>
                  <td>{r.status === 'Active' ? <CombinedBadge /> : <span className="afac-status is-leave">Unmerged</span>}{r.status === 'Active' && !r.scheduled && <span className="tdash-muted text-xs block">Not on the timetable</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && opts && (
        <CreateModal
          opts={opts}
          onClose={() => setCreating(false)}
          onCreated={(item) => { setCreating(false); flash(`${item.mergedClassCode} created: ${item.label}`); navigate(`/admin/merged-classes/${item._id}`); }}
        />
      )}
    </AcademicShell>
  );
}

/* ───────── Detail ───────── */

function StudentList({ id, filters: opts }) {
  const [f, setF] = useState({ programId: '', sectionId: '', q: '' });
  const query = useDebounced(f.q);
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api.fetchClass(id, { programId: f.programId, sectionId: f.sectionId, q: query }).then((d) => setRows(d.students)).catch(() => setRows([]));
  }, [id, f.programId, f.sectionId, query]);
  return (
    <section className="tdash-card">
      <header className="tasg-head">
        <h2><Users className="w-4 h-4" aria-hidden="true" /> Students {rows ? `(${rows.length})` : ''}</h2>
      </header>
      <div className="mrg-filters">
        <select className="feham-field" value={f.programId} onChange={(e) => setF({ ...f, programId: e.target.value })} aria-label="Program">
          <option value="">All programs</option>
          {opts.programs.map((p) => <option key={p._id} value={p._id}>{p.code}</option>)}
        </select>
        <select className="feham-field" value={f.sectionId} onChange={(e) => setF({ ...f, sectionId: e.target.value })} aria-label="Section">
          <option value="">All sections</option>
          {opts.sections.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
        </select>
        <input className="feham-field" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Name or registration no." aria-label="Search students" />
      </div>
      {!rows ? <LoadingState /> : rows.length === 0 ? <p className="tdash-muted text-sm">No students match.</p> : (
        <div className="overflow-x-auto">
          <table className="afac-table w-full">
            <thead><tr><th>Student</th><th>Registration no.</th><th>Program</th><th>Section</th><th>Own course</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={`${s._id}|${s.offeringId}`}>
                  <td>{s.name}<span className="tdash-muted text-xs block">{s.email}</span></td>
                  <td>{s.registrationNo || '—'}</td>
                  <td>{s.program?.code || '—'}</td>
                  <td>{s.section?.name || '—'}</td>
                  <td><span className="tdash-muted text-xs">{s.courseCode} · {s.offeringCode}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function UnmergeModal({ item, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [ok, setOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try { onDone(await api.unmerge(item._id, reason.trim())); } catch (e2) { setErr(e2.message); } finally { setSaving(false); }
  }
  return (
    <Modal title={`Unmerge ${item.mergedClassCode}?`} subtitle={item.label} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <ul className="mrg-notes is-warn">
          <li><Info className="w-4 h-4" aria-hidden="true" /><span>Each section goes back to its own course page. Attendance registers, assignments, quiz attempts, exam marks and results are all kept.</span></li>
          <li><Info className="w-4 h-4" aria-hidden="true" /><span>The combined course stays available read-only as the record of the work done together.</span></li>
          <li><AlertTriangle className="w-4 h-4" aria-hidden="true" /><span>Only {item.offerings.find((o) => String(o._id) === String(item.hostOfferingId))?.label || 'the host section'} keeps the timetable slot; give the other sections their own slot afterwards.</span></li>
        </ul>
        <label className="mrg-step"><span>Reason (optional)</span>
          <input className="feham-field w-full" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <label className="mrg-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I understand; unmerge this class</label>
        {err && <p className="feham-alert feham-alert-error" role="alert">{err}</p>}
        <footer className="afac-modal-foot">
          <button type="button" className="tdash-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="tdash-btn-danger" disabled={!ok || saving}><Split className="w-4 h-4" aria-hidden="true" /> {saving ? 'Unmerging…' : 'Unmerge'}</button>
        </footer>
      </form>
    </Modal>
  );
}

function AddModal({ item, canCoTeach, onClose, onDone }) {
  const [chosen, setChosen] = useState([]);
  const [co, setCo] = useState({ approved: false, reason: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const current = item.offerings.map((o) => String(o._id));
  const extra = useMemo(() => (co.approved ? { coTeaching: co } : {}), [co]);
  const state = usePreview(chosen.length ? [...current, ...chosen] : [], { ...extra, mergedClassId: item._id });
  async function submit(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try { onDone(await api.updateMerge(item._id, { addOfferingIds: chosen, ...extra })); } catch (e2) { setErr(e2.message); } finally { setSaving(false); }
  }
  return (
    <Modal title="Add offerings" subtitle={`${item.mergedClassCode} · ${item.term?.name || ''}`} onClose={onClose} wide>
      <form onSubmit={submit} className="mrg-create">
        <div className="mrg-step">
          <span>Offerings of the same term</span>
          <OfferingPicker semesterId={item.term?._id} chosen={[current[0], ...chosen]} setChosen={(ids) => setChosen(ids.filter((x) => x !== current[0] && !current.includes(x)))} exclude={current.slice(1)} mergeId={String(item._id)} />
        </div>
        <aside className="mrg-side">
          {chosen.length ? <PreviewPanel state={state} /> : <p className="tdash-muted text-sm">Choose the offerings to add.</p>}
          <Exceptions preview={state.data} canCoTeach={canCoTeach} co={co} setCo={setCo} eq={{ confirmed: false }} setEq={() => {}} />
          {err && <p className="feham-alert feham-alert-error" role="alert">{err}</p>}
          <footer className="afac-modal-foot">
            <button type="button" className="tdash-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="tdash-btn-primary" disabled={saving || !chosen.length || !state.data?.ok}>{saving ? 'Saving…' : 'Add to class'}</button>
          </footer>
        </aside>
      </form>
    </Modal>
  );
}

export function AdminMergedClassDetailPage() {
  const { id } = useParams();
  const { toast, flash } = useFlash();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState(null);
  const [opts, setOpts] = useState(null);
  const [title, setTitle] = useState(null);
  const load = useCallback(() => {
    setErr('');
    return api.fetchClass(id).then(setData).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(() => { load(); api.fetchOptions().then(setOpts).catch(() => {}); }, [load]);

  if (err && !data) return <AcademicShell><ErrorState message={err} onRetry={load} /></AcademicShell>;
  if (!data) return <AcademicShell><LoadingState /></AcademicShell>;
  const { item, canManage } = data;
  const active = item.status === 'Active';

  async function saveTitle(e) {
    e.preventDefault();
    try { await api.updateMerge(item._id, { title }); setTitle(null); flash('Title saved'); load(); } catch (e2) { flash(e2.message); }
  }
  async function remove(o) {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remove ${api.groupLabel(o)} from this class? Its students keep everything done so far and go back to their own course.`)) return;
    try { await api.updateMerge(item._id, { removeOfferingIds: [o._id] }); flash(`${o.label} removed`); load(); } catch (e2) { flash(e2.message); }
  }

  return (
    <AcademicShell>
      <PageHead
        title={item.title}
        subtitle={`${item.mergedClassCode} · ${item.course?.code} ${item.course?.title} · ${item.term?.name || item.session?.name || ''}`}
        actions={(
          <>
            <Link to="/admin/merged-classes" className="tdash-btn-ghost">All merged classes</Link>
            {canManage && active && <button type="button" className="tdash-btn-danger" onClick={() => setModal('unmerge')}><Split className="w-4 h-4" aria-hidden="true" /> Unmerge</button>}
          </>
        )}
      />
      <Toast message={toast} />
      {!active && (
        <p className="mrg-notes is-warn" role="status"><Info className="w-4 h-4" aria-hidden="true" /> Unmerged {formatDate(item.dissolvedAt)}{item.dissolvedBy ? ` by ${item.dissolvedBy}` : ''}{item.dissolveReason ? `: ${item.dissolveReason}` : ''}. All records were kept.</p>
      )}
      <section className="mrg-stats" aria-label="Summary">
        <div className="tdash-card"><span>Status</span><strong>{active ? <CombinedBadge /> : 'Unmerged'}</strong></div>
        <div className="tdash-card"><span>Students</span><strong>{item.totalStudents}</strong></div>
        <div className="tdash-card"><span>Teacher</span><strong>{item.teachers.map((t) => t.name).join(', ') || '—'}</strong></div>
        <div className="tdash-card"><span>Timetable</span><strong>{api.scheduleText(item.schedule)}</strong></div>
        <div className="tdash-card"><span>Credit hours (each)</span><strong>{api.creditText(item.course)}</strong></div>
      </section>
      {item.coTeaching && <p className="tdash-muted text-xs mb-2">Co-teaching approved: {item.coTeaching.reason}</p>}
      {item.equivalence && <p className="tdash-muted text-xs mb-2">Equivalent content confirmed: {item.equivalence.reason}</p>}

      {canManage && active && (
        <section className="tdash-card mrg-edit">
          {title == null ? (
            <button type="button" className="tdash-btn-ghost" onClick={() => setTitle(item.title)}>Rename</button>
          ) : (
            <form onSubmit={saveTitle} className="mrg-filters">
              <input className="feham-field" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" required />
              <button type="submit" className="tdash-btn-primary">Save</button>
              <button type="button" className="tdash-btn-ghost" onClick={() => setTitle(null)}>Cancel</button>
            </form>
          )}
          <button type="button" className="tdash-btn-ghost" onClick={() => setModal('add')}><Plus className="w-4 h-4" aria-hidden="true" /> Add offerings</button>
        </section>
      )}

      <div className="mrg-detail">
        <section className="tdash-card">
          <header className="tasg-head"><h2><Layers className="w-4 h-4" aria-hidden="true" /> Original course offerings ({item.offerings.length})</h2></header>
          <ul className="mrg-off-list">
            {item.offerings.map((o) => (
              <li key={o._id} className="mrg-off is-static">
                <div className="mrg-off-main">
                  <span className="mrg-off-title"><span className="tasg-code">{o.code}</span> {o.title} {String(o._id) === String(item.hostOfferingId) && <span className="mrg-first" title="Holds the shared timetable slot">Timetable host</span>}</span>
                  <span className="tdash-muted text-xs">{api.groupLabel(o)} · {o.department?.name || '—'} · {o.offeringId} · {o.teacher?.name || 'No teacher'} · {api.creditText(o)} CH · {o.students} students</span>
                </div>
                {canManage && active && item.offerings.length > 2 && String(o._id) !== String(item.hostOfferingId) && (
                  <button type="button" className="tdash-icon-btn sm" aria-label={`Remove ${o.label}`} onClick={() => remove(o)}><Trash2 className="w-4 h-4" /></button>
                )}
              </li>
            ))}
          </ul>
          <h3 className="mrg-sub">Program breakdown</h3>
          <Breakdown rows={item.breakdown} />
        </section>
        <section className="tdash-card">
          <header className="tasg-head"><h2>History</h2></header>
          <ol className="mrg-history">
            {item.history.map((h, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <li key={i}><strong>{h.action}</strong> {h.note && <span>· {h.note}</span>}<span className="tdash-muted text-xs block">{formatDate(h.at)}{h.by ? ` · ${h.by}` : ''}</span></li>
            ))}
          </ol>
        </section>
      </div>
      <StudentList id={item._id} filters={data.filters} />

      {modal === 'unmerge' && (
        <UnmergeModal item={item} onClose={() => setModal(null)} onDone={(res) => { setModal(null); flash(`Unmerged.${res.needsSchedule?.length ? ` ${res.needsSchedule.length} section(s) need their own timetable slot.` : ''}`); load(); }} />
      )}
      {modal === 'add' && (
        <AddModal item={item} canCoTeach={!!opts?.canCoTeach} onClose={() => setModal(null)} onDone={() => { setModal(null); flash('Offerings added'); load(); }} />
      )}
    </AcademicShell>
  );
}
