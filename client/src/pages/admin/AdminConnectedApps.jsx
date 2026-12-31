/**
 * Admin → Connected Apps: the admin's own Composio connections (Gmail, Google Calendar, Drive, Sheets, Notion,
 * Slack) used by the admin AI assistant, a Test button per app, the actions the assistant is allowed to run, and
 * the append-only audit log of every AI action. Needs admin.integrations.manage (checked by the server and the
 * AI engine); students and teachers keep their own personal Connected Apps page.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, ExternalLink, FlaskConical, Plug, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';
import { AcademicShell, PageHead } from '../../components/admin/AcademicUI';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as agent from '../../lib/adminAgent';

const STATUS_STYLE = {
  success: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-rose-50 text-rose-700',
  denied: 'bg-rose-50 text-rose-700',
  pending_confirmation: 'bg-amber-50 text-amber-800',
  cancelled: 'bg-slate-100 text-slate-600',
  expired: 'bg-slate-100 text-slate-600',
};
const STATUS_LABEL = { pending_confirmation: 'waiting for confirm' };
const select = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200';

function AuditLog() {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setRows((await agent.listAudit({ status, limit: 100 })).logs); } catch (err) { setError(friendlyError(err)); }
  }, [status]);
  useEffect(() => { load(); }, [load]);
  return (
    <section className="feham-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-[#1e2f4d]">AI action audit log</h2>
          <p className="text-xs text-slate-500">Every action the admin AI assistant ran, proposed, or was refused. Rows can never be edited or deleted.</p>
        </div>
        <div className="flex items-center gap-2">
          <select className={select} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by result">
            <option value="">All results</option>
            {Object.keys(STATUS_STYLE).map((s) => <option key={s} value={s}>{STATUS_LABEL[s] || s}</option>)}
          </select>
          <button type="button" className="tdash-btn-ghost" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</button>
        </div>
      </div>
      <ErrorState message={error} onRetry={load} />
      {!rows && !error && <LoadingState text="Loading the audit log…" />}
      {rows && rows.length === 0 && <EmptyState title="No AI actions yet">Actions the admin assistant takes appear here.</EmptyState>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Who</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Target</th><th className="px-3 py-2">Result</th><th className="px-3 py-2">Details</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{new Date(row.at).toLocaleString()}</td>
                  <td className="px-3 py-2 text-xs">{row.actor ? `${row.actor.name} (${row.actor.role})` : '—'}</td>
                  <td className="px-3 py-2 font-mono text-xs">{row.action}<span className="block font-sans text-slate-400">{row.via === 'confirmation' ? 'after Confirm' : 'from AI chat'}</span></td>
                  <td className="px-3 py-2 text-xs">{row.targetType ? `${row.targetType} ${row.targetId}` : '—'}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[row.resultStatus] || 'bg-slate-100'}`}>{STATUS_LABEL[row.resultStatus] || row.resultStatus}</span>{row.error && <span className="mt-1 block max-w-xs text-xs text-rose-600">{row.error}</span>}</td>
                  <td className="px-3 py-2"><details><summary className="cursor-pointer text-xs text-teal-700">Input</summary><pre className="mt-1 max-w-md overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(row.payload, null, 2)}</pre></details></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function AdminConnectedAppsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [catalog, setCatalog] = useState(null);
  const [connections, setConnections] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [tests, setTests] = useState({});

  const load = useCallback(async () => {
    setError('');
    try {
      const [cat, conn] = await Promise.all([agent.connectedAppsCatalog(), agent.listIntegrations().catch((err) => ({ error: friendlyError(err) }))]);
      setCatalog(cat);
      setConnections(conn);
    } catch (err) { setError(friendlyError(err)); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Back from the Composio sign-in page.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.get('provider') && !params.get('status')) return;
    setNotice(params.get('status') === 'failed' ? 'The connection was not completed. You can try again.' : 'Authorization finished. Checking the connection now.');
    navigate('/admin/connected-apps', { replace: true });
    load();
  }, [location.search, navigate, load]);

  async function connect(slug) {
    setBusy(slug);
    setError('');
    try {
      const { redirectUrl } = await agent.connectIntegration(slug);
      window.location.assign(redirectUrl);
    } catch (err) { setError(friendlyError(err)); setBusy(''); }
  }

  async function disconnect(app, provider) {
    if (!window.confirm(`Disconnect ${app.label}? The admin assistant will no longer be able to use it.`)) return;
    setBusy(app.slug);
    try {
      await agent.disconnectIntegration(app.slug, provider.connectedAccountId);
      setNotice(`${app.label} disconnected.`);
      await load();
    } catch (err) { setError(friendlyError(err)); } finally { setBusy(''); }
  }

  async function test(app) {
    setTests((t) => ({ ...t, [app.slug]: { running: true } }));
    try {
      const result = await agent.testConnectedApp(app.slug);
      setTests((t) => ({ ...t, [app.slug]: { ok: true, text: `Works: ${result.action} answered.` } }));
    } catch (err) {
      setTests((t) => ({ ...t, [app.slug]: { ok: false, text: friendlyError(err) } }));
    }
  }

  const providers = connections?.providers || [];
  return (
    <AcademicShell>
      <PageHead
        title="Connected Apps"
        subtitle="Apps the admin AI assistant may use for you: email from your Gmail, calendar events, Drive files, sheets, Notion pages and Slack messages. Actions that change anything wait for your Confirm."
        actions={<button type="button" className="tdash-btn-ghost" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</button>}
      />
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
      <ErrorState message={error} onRetry={load} />
      {!catalog && !error && <LoadingState text="Loading your apps…" />}
      {catalog && (
        <div className="space-y-4">
          {connections?.error && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">The AI engine could not list your connections: {connections.error}</p>}
          {connections && connections.configured === false && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Composio is not set up: add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.</p>
          )}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {catalog.toolkits.map((app) => {
              const provider = providers.find((p) => p.slug === app.slug) || { status: 'disconnected' };
              const connected = provider.status === 'connected';
              const actions = catalog.actions.filter((a) => a.toolkit === app.slug);
              const result = tests[app.slug];
              return (
                <section key={app.slug} className="feham-card flex flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="flex items-center gap-2 font-semibold text-[#1e2f4d]"><Plug className="h-4 w-4 text-teal-700" /> {app.label}</h2>
                    {connected
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Connected</span>
                      : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{provider.status === 'pending' ? 'Authorization pending' : 'Not connected'}</span>}
                  </div>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {actions.map((a) => (
                      <li key={a.slug} className="flex items-start gap-2">
                        <span className={`mt-0.5 rounded px-1.5 text-[10px] font-bold uppercase ${a.kind === 'write' ? 'bg-amber-50 text-amber-800' : 'bg-sky-50 text-sky-700'}`}>{a.kind === 'write' ? 'asks first' : 'read'}</span>
                        {a.label}
                      </li>
                    ))}
                    {app.slug === 'gmail' && <li className="flex items-start gap-2"><span className="mt-0.5 rounded bg-amber-50 px-1.5 text-[10px] font-bold uppercase text-amber-800">asks first</span> Send email (send_email, when the server has no email service)</li>}
                  </ul>
                  {result && <p className={`rounded-lg px-3 py-2 text-xs ${result.running ? 'bg-slate-50 text-slate-600' : result.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{result.running ? 'Testing…' : result.text}</p>}
                  <div className="mt-auto flex flex-wrap gap-2">
                    {connected ? (
                      <>
                        {app.testable && <button type="button" className="tdash-btn-ghost" disabled={result?.running} onClick={() => test(app)}><FlaskConical className="h-4 w-4" /> Test</button>}
                        <button type="button" className="tdash-btn-ghost" disabled={busy === app.slug} onClick={() => disconnect(app, provider)}><Unplug className="h-4 w-4" /> Disconnect</button>
                      </>
                    ) : (
                      <button type="button" className="tdash-btn-primary" disabled={busy === app.slug || connections?.configured === false} onClick={() => connect(app.slug)}>
                        <ExternalLink className="h-4 w-4" /> {busy === app.slug ? 'Opening…' : 'Connect'}
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
          <p className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 text-teal-700" /> Connections belong to your admin account only. Nothing here deletes, trashes or shares data, and students and teachers cannot use these connections or this page.</p>
          <AuditLog />
        </div>
      )}
    </AcademicShell>
  );
}
