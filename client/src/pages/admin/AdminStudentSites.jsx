/**
 * Admin: student site moderation queue (AI Site Studio). Lists sites by status with their security-flag counts; the
 * review shows the exact submitted version next to what is live now (both sandboxed), the risk scanner's flags and
 * the prompt history, and records Approve / Request changes / Reject / Suspend with a note. The server checks the
 * admin.sites.moderate permission on every request.
 */
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Monitor, RefreshCw, ShieldAlert, Smartphone } from 'lucide-react';
import SitePreviewFrame from '../../components/SitePreviewFrame';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as studio from '../../lib/siteStudio';

const FILTERS = [
  ['pending_approval', 'Pending'],
  ['published', 'Live'],
  ['rejected', 'Not approved'],
  ['suspended', 'Suspended'],
  ['draft', 'Drafts'],
  ['', 'All'],
];
const SEVERITY_TONE = {
  warning: 'bg-amber-100 text-amber-800',
  removed: 'bg-slate-100 text-slate-700',
  blocked: 'bg-red-100 text-red-800',
};
const ACTION_LABEL = { approve: 'Approved', reject: 'Rejected', request_changes: 'Changes requested', suspend: 'Suspended' };

function Badge({ site }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${studio.STATUS_TONE[site.status] || ''}`}>{studio.statusLabel(site)}</span>;
}

function Review({ siteId, onDecided }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [device, setDevice] = useState('desktop');
  const [page, setPage] = useState(''); // '' = home page
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await studio.getStudentSite(siteId));
      setError('');
    } catch (err) {
      setError(friendlyError(err));
    }
  }, [siteId]);
  useEffect(() => { setData(null); setNote(''); setMessage(''); load(); }, [load]);

  async function decide(action) {
    if (action === 'suspend' && !window.confirm('Take this site offline now? It stops being public immediately.')) return;
    setBusy(action);
    setError('');
    try {
      const result = await studio.decideStudentSite(siteId, { action, note, versionId: action === 'approve' ? data.review?.id : undefined });
      setData(result);
      setNote('');
      setMessage(`${ACTION_LABEL[action]}. The student has been notified.`);
      onDecided();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  if (!data) return error ? <ErrorState message={error} onRetry={load} /> : <LoadingState />;
  const { site, student, review, live } = data;
  const pending = site.status === 'pending_approval' && data.reviewIsSubmission;
  const canApprove = (pending || site.status === 'suspended') && review;
  const flags = review?.securityFlags || [];
  // Every page of either version, so the reviewer can check each one before approving.
  const pageTabs = [{ slug: '', title: 'Home' }];
  for (const p of [...(review?.pages || []), ...(live?.pages || [])]) {
    if (!pageTabs.some((tab) => tab.slug === p.slug)) pageTabs.push({ slug: p.slug, title: p.title });
  }
  const pageOf = (version) => (page ? version?.pages?.find((p) => p.slug === page)?.previewHtml : version?.previewHtml);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-[#1e2f4d]">{student.name} <span className="font-normal text-slate-500">· /org/{site.slug}</span></h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge site={site} />
            {student.rollNumber && <span>{student.rollNumber}</span>}
            {site.submittedAt && <span>Submitted {new Date(site.submittedAt).toLocaleString()}</span>}
            {site.isLive && <a href={studio.liveSiteUrl(site.livePath)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-teal-700 hover:underline"><ExternalLink className="h-3 w-3" /> Open live site</a>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Preview size">
            {[['desktop', Monitor, 'Desktop'], ['mobile', Smartphone, 'Mobile']].map(([key, Icon, label]) => (
              <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${device === key ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}>
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Reload" onClick={load}><RefreshCw className="h-4 w-4" /></button>
        </div>
      </div>

      {pageTabs.length > 1 && (
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Pages to review">
          <span className="mr-1 text-xs font-semibold uppercase text-slate-500">Pages</span>
          {pageTabs.map((tab) => (
            <button key={tab.slug || 'home'} type="button" role="tab" aria-selected={page === tab.slug} onClick={() => setPage(tab.slug)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${page === tab.slug ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
              {tab.title}{tab.slug ? ` /${tab.slug}` : ''}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-3 xl:grid-cols-2">
        {[
          [review, pending ? `Submitted version v${review?.versionNumber}` : `Current draft v${review?.versionNumber ?? ''}`, 'No draft.'],
          [live, live ? `Currently live v${live.versionNumber}` : 'Currently live', 'Nothing is live yet.'],
        ].map(([version, label, empty]) => {
          const html = pageOf(version);
          return (
            <div key={label} className="feham-card overflow-hidden">
              <p className="border-b border-slate-200 px-3 py-2 text-sm font-semibold text-[#1e2f4d]">{label}{page ? ` · /${page}` : ''}</p>
              {!version && <p className="p-6 text-center text-sm text-slate-500">{empty}</p>}
              {version && !html && <p className="p-6 text-center text-sm text-slate-500">This version has no /{page} page.</p>}
              {version && html && <div className="h-[32rem]"><SitePreviewFrame html={html} title={`${label}${page ? ` /${page}` : ''}`} device={device} /></div>}
            </div>
          );
        })}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="feham-card p-4">
          <h4 className="mb-2 flex items-center gap-2 font-semibold text-[#1e2f4d]"><ShieldAlert className="h-4 w-4 text-amber-600" /> Security findings ({flags.length})</h4>
          {flags.length ? (
            <ul className="space-y-1.5 text-sm">
              {flags.map((flag, index) => (
                <li key={`${flag.code}-${index}`} className="flex items-start gap-2">
                  <span className={`shrink-0 rounded px-1.5 text-[11px] font-semibold uppercase ${SEVERITY_TONE[flag.severity] || ''}`}>{flag.severity}</span>
                  <span><strong className="font-medium">{flag.where.toUpperCase()}</strong> · {flag.detail}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">The scanner found nothing in this version.</p>}
          <p className="mt-2 text-xs text-slate-500">“Removed” items were stripped before saving; “warning” items are allowed but worth a look (for example a number typed in instead of a verified data slot).</p>
        </div>
        <div className="feham-card p-4">
          <h4 className="mb-2 font-semibold text-[#1e2f4d]">Prompt history</h4>
          <ol className="max-h-64 space-y-2 overflow-y-auto text-sm">
            {data.history.map((version) => (
              <li key={version.id} className="border-b border-slate-100 pb-2 last:border-0">
                <span className="font-medium">v{version.versionNumber}</span> <span className="text-xs text-slate-500">{version.source} · {new Date(version.createdAt).toLocaleString()}</span>
                {version.promptUsed && <p className="text-slate-700">“{version.promptUsed}”</p>}
                {version.aiSummary && <p className="text-slate-500">{version.aiSummary}</p>}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="feham-card space-y-3 p-4">
        <label htmlFor="review-note" className="block font-semibold text-[#1e2f4d]">Feedback note to the student</label>
        <textarea id="review-note" rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)}
          placeholder="Required to reject, request changes or suspend. Optional when approving."
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200" />
        <ErrorState message={error} />
        {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="tdash-btn-danger" disabled={Boolean(busy) || site.status === 'suspended'} onClick={() => decide('suspend')}>{busy === 'suspend' ? 'Suspending…' : 'Suspend'}</button>
          <button type="button" className="tdash-btn-ghost" disabled={Boolean(busy) || !pending} onClick={() => decide('reject')}>{busy === 'reject' ? 'Rejecting…' : 'Reject'}</button>
          <button type="button" className="tdash-btn-ghost" disabled={Boolean(busy) || !pending} onClick={() => decide('request_changes')}>{busy === 'request_changes' ? 'Sending…' : 'Request changes'}</button>
          <button type="button" className="tdash-btn-primary" disabled={Boolean(busy) || !canApprove} onClick={() => decide('approve')}>
            {busy === 'approve' ? 'Approving…' : site.status === 'suspended' ? `Reinstate v${review?.versionNumber ?? ''}` : `Approve v${review?.versionNumber ?? ''}`}
          </button>
        </div>
      </div>

      {data.decisions.length > 0 && (
        <div className="feham-card p-4">
          <h4 className="mb-2 font-semibold text-[#1e2f4d]">Decisions</h4>
          <ul className="space-y-1 text-sm">
            {data.decisions.map((d) => (
              <li key={d.id}><strong>{ACTION_LABEL[d.action]}</strong>{d.versionNumber ? ` v${d.versionNumber}` : ''} by {d.admin} · {new Date(d.createdAt).toLocaleString()}{d.note ? ` — ${d.note}` : ''}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function AdminStudentSitesPage() {
  const [status, setStatus] = useState('pending_approval');
  const [query, setQuery] = useState('');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    try {
      setList(await studio.listStudentSites({ status, q: query }));
      setError('');
    } catch (err) {
      setError(err.code === 'SITES_DISABLED' ? 'Student websites are turned off (STUDENT_SITES_ENABLED).' : friendlyError(err));
    }
  }, [status, query]);
  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter by status">
          {FILTERS.map(([key, label]) => (
            <button key={key || 'all'} type="button" role="tab" aria-selected={status === key} onClick={() => { setStatus(key); setSelected(null); }}
              className={`rounded-full px-3 py-1 text-sm font-medium ${status === key ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
              {label}{key && list?.counts?.[key] ? ` (${list.counts[key]})` : ''}
            </button>
          ))}
        </div>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student or address" aria-label="Search student sites"
          className="w-64 max-w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200" />
      </div>

      <ErrorState message={error} onRetry={load} />
      {!list && !error && <LoadingState />}
      {list && !list.sites.length && <EmptyState title="No sites here">Nothing matches this filter.</EmptyState>}
      {list?.sites.length > 0 && (
        <div className="feham-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr><th className="px-3 py-2">Student</th><th className="px-3 py-2">Address</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Security flags</th><th className="px-3 py-2">Submitted</th><th className="px-3 py-2"><span className="sr-only">Review</span></th></tr>
            </thead>
            <tbody>
              {list.sites.map((site) => (
                <tr key={site.id} className={`border-b border-slate-100 last:border-0 ${selected === site.id ? 'bg-teal-50' : ''}`}>
                  <td className="px-3 py-2"><span className="font-medium text-[#1e2f4d]">{site.student.name}</span>{site.student.rollNumber && <span className="block text-xs text-slate-500">{site.student.rollNumber}</span>}</td>
                  <td className="px-3 py-2 text-slate-600">/org/{site.slug}</td>
                  <td className="px-3 py-2"><Badge site={site} /></td>
                  <td className="px-3 py-2">{site.securityFlagCount ? <span className={site.securityWarningCount ? 'font-semibold text-amber-700' : 'text-slate-600'}>{site.securityFlagCount}{site.securityWarningCount ? ` (${site.securityWarningCount} to check)` : ''}</span> : <span className="text-slate-400">0</span>}</td>
                  <td className="px-3 py-2 text-slate-600">{site.submittedAt ? new Date(site.submittedAt).toLocaleDateString() : '—'}</td>
                  <td className="px-3 py-2 text-right"><button type="button" className="tdash-btn-ghost" onClick={() => setSelected(site.id)}>Review</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && <Review siteId={selected} onDecided={load} />}
    </div>
  );
}
