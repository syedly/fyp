/**
 * Admin: find any student or teacher (name, roll number, faculty / employee id, email, CNIC, phone…) and open their
 * complete record, the same report the Feham AI chat links to, with a PDF download. The server decides what this
 * admin may see (all, or a coordinator's own department) and logs every record view.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, FileText, Search, Sparkles } from 'lucide-react';
import { AcademicShell, EmptyState, ErrorState, LoadingState, PageHead } from '../../components/admin/AcademicUI';
import { apiDownload, apiJSON, friendlyError } from '../../lib/api';
import UserAvatar from '../../components/UserAvatar';

const ROLES = [['', 'Everyone'], ['Student', 'Students'], ['Teacher', 'Teachers']];
const openAssistant = () => window.dispatchEvent(new CustomEvent('feham:open-assistant'));

export function AdminPeopleLookupPage() {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const req = useRef(0);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setData(null); setErr(''); return undefined; }
    const id = window.setTimeout(() => {
      const n = ++req.current;
      setLoading(true); setErr('');
      apiJSON(`/admin-ai/people?${new URLSearchParams({ q, ...(role ? { role } : {}), limit: '25' })}`)
        .then((d) => { if (n === req.current) setData(d); })
        .catch((e) => { if (n === req.current) setErr(friendlyError(e)); })
        .finally(() => { if (n === req.current) setLoading(false); });
    }, 300);
    return () => window.clearTimeout(id);
  }, [search, role]);

  return (
    <AcademicShell>
      <PageHead
        title="Person Lookup & Reports"
        subtitle="Type anything about a student or teacher (name, roll number, faculty or employee id, email, CNIC or phone) and open their complete record with a PDF. You can also ask Feham AI in the chat."
        actions={<button type="button" className="tdash-btn-ghost" onClick={openAssistant}><Sparkles className="w-4 h-4" aria-hidden="true" /> Ask Feham AI</button>}
      />
      <div className="tdash-card pr-search">
        <label className="pr-search-box">
          <Search className="w-4 h-4" aria-hidden="true" />
          <span className="sr-only">Search students and teachers</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. Fahad, BSCS-F27-12, FAC-2026-052, 35202-…" autoFocus />
        </label>
        <div className="feham-tabs" role="tablist" aria-label="Who">
          {ROLES.map(([k, l]) => <button key={k || 'all'} type="button" role="tab" aria-selected={role === k} className="feham-tab" onClick={() => setRole(k)}>{l}</button>)}
        </div>
      </div>
      <ErrorState message={err} />
      {search.trim().length < 2 ? (
        <EmptyState title="Search for a person">Results appear as you type (at least 2 characters).</EmptyState>
      ) : !data ? !err && <LoadingState text="Searching…" /> : data.items.length === 0 ? (
        <EmptyState title="Nobody found">No student or teacher in your access matches “{data.query}”.</EmptyState>
      ) : (
        <div className={`tdash-card afac-table-card acad-table-wrap overflow-x-auto p-0 ${loading ? 'is-refreshing' : ''}`}>
          <table className="afac-table w-full">
            <thead><tr><th>Name</th><th>Role</th><th>Id</th><th>Program / Department</th><th>Status</th><th aria-label="Report" /></tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p._id}>
                  <td><div className="with-av"><UserAvatar id={p._id} name={p.name} /><div><p className="font-semibold">{p.name}</p><p className="text-xs text-gray-500">{p.email}</p></div></div></td>
                  <td>{p.role}</td>
                  <td>{p.role === 'Student' ? (p.rollNumber || '—') : (p.facultyId || p.employeeId || '—')}</td>
                  <td>{p.role === 'Student' ? [p.program, p.section, p.semester && `Sem ${p.semester}`].filter(Boolean).join(' · ') || '—' : [p.designation, p.department].filter(Boolean).join(' · ') || '—'}</td>
                  <td>{p.status || '—'}</td>
                  <td className="text-right"><Link className="tdash-btn-ghost" to={p.reportPage}><FileText className="w-4 h-4" aria-hidden="true" /> Report</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AcademicShell>
  );
}

function Section({ sec }) {
  return (
    <section className="tdash-card pr-section">
      <h2 className="pr-section-title">{sec.title}</h2>
      {sec.kv && (
        <dl className="pr-kv">
          {sec.kv.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v == null || v === '' ? '—' : String(v)}</dd></div>
          ))}
        </dl>
      )}
      {sec.table && (sec.table.rows.length ? (
        <div className="overflow-x-auto">
          <table className="afac-table w-full pr-table">
            <thead><tr>{sec.table.columns.map(([c]) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{sec.table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v == null || v === '' ? '—' : String(v)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="text-sm text-gray-500">None.</p>)}
      {sec.text && <p className="text-sm text-gray-700">{sec.text}</p>}
    </section>
  );
}

export function AdminPersonReportPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null); setErr('');
    apiJSON(`/admin-ai/people/${id}?view=sections`)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setErr(friendlyError(e)); });
    return () => { alive = false; };
  }, [id]);

  async function pdf() {
    setBusy(true);
    try { await apiDownload(`/admin-ai/people/${id}/pdf`, 'record.pdf'); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  const r = data?.record;
  const sub = r ? (r.type === 'Student'
    ? [r.academic?.rollNumber, r.academic?.program, r.academic?.section && `Section ${r.academic.section}`].filter(Boolean).join(' · ')
    : [r.employment?.facultyId, r.employment?.designation, r.employment?.homeDepartment].filter(Boolean).join(' · ')) : '';
  return (
    <AcademicShell>
      <PageHead
        title={r ? `${r.account?.name} — ${r.type} record` : 'Person record'}
        subtitle={r ? `${sub || r.account?.officialEmail} · generated ${new Date(r.generatedAt).toLocaleString('en-GB')} from the live database` : err ? 'This record could not be opened.' : 'Loading the complete record…'}
        actions={(
          <>
            <Link to="/admin/people?tab=lookup" className="tdash-btn-ghost"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> Lookup</Link>
            <button type="button" className="feham-btn" onClick={pdf} disabled={!r || busy}><Download className="w-4 h-4" aria-hidden="true" /> {busy ? 'Preparing…' : 'Download PDF'}</button>
          </>
        )}
      />
      <ErrorState message={err} />
      {!data ? !err && <LoadingState /> : (
        <div className="pr-sections">
          <div className="with-av"><UserAvatar id={id} name={r?.account?.name} className="user-av is-large" size={320} /><div><p className="font-bold text-lg text-[#1e2f4d]">{r?.account?.name}</p><p className="tdash-muted text-sm">{sub || r?.account?.officialEmail}</p></div></div>
          {data.sections.map((sec) => <Section key={sec.title} sec={sec} />)}
        </div>
      )}
    </AcademicShell>
  );
}
