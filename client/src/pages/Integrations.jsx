import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, ExternalLink, HardDrive, Loader2, Mail, RefreshCw, ShieldCheck, Table2, Unplug } from 'lucide-react';
import { aiJSON, friendlyError } from '../lib/api';
import { ErrorState, PageNav } from '../components/ui';

const APPS = [
  { slug: 'gmail', name: 'Gmail', description: 'Search your inbox and ask for summaries of messages.', icon: Mail },
  { slug: 'googledrive', name: 'Google Drive', description: 'Find and summarize files you can already access.', icon: HardDrive },
  { slug: 'googlesheets', name: 'Google Sheets', description: 'Look up spreadsheet data and ask questions about it.', icon: Table2 },
];

export default function Integrations() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const location = useLocation();
  const navigate = useNavigate();

  async function refresh() {
    setError('');
    try {
      setData(await aiJSON('/integrations'));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const status = params.get('status');
    if (!status) return;
    setNotice(status === 'success'
      ? 'Authorization finished. Checking the connection status now.'
      : 'The connection was not completed. You can try again when ready.');
    navigate('/integrations', { replace: true });
    refresh();
  }, [location.search]);

  async function connect(slug) {
    setBusy(slug);
    setError('');
    try {
      const { redirectUrl } = await aiJSON(`/integrations/${slug}/connect`, { method: 'POST' });
      window.location.assign(redirectUrl);
    } catch (err) {
      setError(friendlyError(err));
      setBusy('');
    }
  }

  async function disconnect(provider) {
    if (!window.confirm(`Disconnect ${provider.name}? The AI will no longer be able to search this account.`)) return;
    setBusy(provider.slug);
    setError('');
    try {
      await aiJSON(`/integrations/${provider.slug}`, {
        method: 'DELETE',
        body: JSON.stringify({ connectedAccountId: provider.connectedAccountId }),
      });
      setNotice(`${provider.name} disconnected.`);
      await refresh();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  const providers = data?.providers || [];

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav />
      <main className="max-w-4xl mx-auto p-4 sm:p-6">
        <div className="mb-6">
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">Personal connections</p>
          <h1 className="text-3xl font-bold text-gray-900 mt-1">Connected apps</h1>
          <p className="text-gray-600 mt-2">Connect your own accounts so the EduPulse assistant can look up information when you ask.</p>
        </div>

        <ErrorState message={error} />
        {notice && <p role="status" className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">{notice}</p>}

        {data && !data.configured && (
          <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Composio is not configured yet.</p>
            <p className="mt-1">Add your Composio project key as <code className="rounded bg-amber-100 px-1">COMPOSIO_API_KEY</code> in <code className="rounded bg-amber-100 px-1">ai-engine/.env</code>, then restart the AI service.</p>
          </div>
        )}

        <div className="grid gap-4">
          {APPS.map((app) => {
            const provider = providers.find((item) => item.slug === app.slug) || { status: 'disconnected' };
            const connected = provider.status === 'connected';
            const Icon = app.icon;
            return (
              <section key={app.slug} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <span className="rounded-xl bg-blue-50 p-3 text-blue-700"><Icon className="h-6 w-6" /></span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-semibold text-lg text-gray-900">{app.name}</h2>
                        {connected && <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-1 text-xs font-medium text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> Connected</span>}
                        {!connected && provider.status === 'pending' && <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Authorization pending</span>}
                      </div>
                      <p className="text-sm text-gray-600 mt-1">{app.description}</p>
                    </div>
                  </div>

                  {connected ? (
                    <button type="button" onClick={() => disconnect({ ...provider, name: app.name })} disabled={busy === app.slug}
                      className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                      {busy === app.slug ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
                      Disconnect
                    </button>
                  ) : provider.connectedAccountId ? (
                    <button type="button" onClick={() => disconnect({ ...provider, name: app.name })} disabled={busy === app.slug}
                      className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                      {busy === app.slug ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                      Remove pending connection
                    </button>
                  ) : (
                    <button type="button" onClick={() => connect(app.slug)} disabled={!data?.configured || busy === app.slug}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                      {busy === app.slug ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                      Connect
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {loading && <div className="mt-4 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Checking connections...</div>}

        <aside className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950">
          <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5" /> Your data and permissions</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-blue-900">
            <li>Connections are per signed-in user and can be disconnected here.</li>
            <li>The assistant is restricted to read-only app tools; it cannot send email or edit, delete, or share files.</li>
            <li>When you ask about a connected app, relevant results are sent to Gemini to generate the answer. Only connect accounts you are comfortable using this way.</li>
          </ul>
        </aside>
      </main>
    </div>
  );
}
