import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, CheckCircle2, ExternalLink, FileText, HardDrive, Loader2, Mail, RefreshCw, ShieldCheck, Table2, Trash2, Unplug, Upload } from 'lucide-react';
import { aiJSON, friendlyError } from '../lib/api';
import { ErrorState, PageNav } from '../components/ui';

const MAX_KNOWLEDGE_FILE_BYTES = 20 * 1024 * 1024;

const APPS = [
  { slug: 'gmail', name: 'Gmail', description: 'Search your inbox and ask for summaries of messages.', icon: Mail },
  { slug: 'googledrive', name: 'Google Drive', description: 'Find and summarize files you can already access.', icon: HardDrive },
  { slug: 'googlesheets', name: 'Google Sheets', description: 'Look up spreadsheet data and ask questions about it.', icon: Table2 },
  { slug: 'notion', name: 'Notion', description: 'Search pages and content in your connected Notion workspace.', icon: BookOpen },
];

export default function Integrations() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [documents, setDocuments] = useState([]);
  const [knowledgeError, setKnowledgeError] = useState('');
  const [knowledgeLoading, setKnowledgeLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [removingDocument, setRemovingDocument] = useState('');
  const [selectedPdf, setSelectedPdf] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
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

  async function refreshKnowledge() {
    setKnowledgeError('');
    try {
      const result = await aiJSON('/knowledge/documents');
      setDocuments(result.documents || []);
    } catch (err) {
      setKnowledgeError(friendlyError(err));
    } finally {
      setKnowledgeLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    refreshKnowledge();
  }, []);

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

  async function addPdf(event) {
    event.preventDefault();
    if (!selectedPdf) {
      setKnowledgeError('Choose a PDF file first.');
      return;
    }
    if (selectedPdf.size > MAX_KNOWLEDGE_FILE_BYTES) {
      setKnowledgeError('PDF files must be 20 MB or smaller.');
      return;
    }
    const formData = new FormData();
    formData.append('file', selectedPdf);
    setUploading(true);
    setKnowledgeError('');
    try {
      const result = await aiJSON('/knowledge/documents', { method: 'POST', body: formData });
      setNotice(`${result.document.filename} was added to your private knowledge base.`);
      setSelectedPdf(null);
      setFileInputKey((key) => key + 1);
      await refreshKnowledge();
    } catch (err) {
      setKnowledgeError(friendlyError(err));
    } finally {
      setUploading(false);
    }
  }

  async function removePdf(document) {
    if (!window.confirm(`Remove ${document.filename} and its indexed content from your knowledge base?`)) return;
    setRemovingDocument(document.id);
    setKnowledgeError('');
    try {
      await aiJSON(`/knowledge/documents/${encodeURIComponent(document.id)}`, { method: 'DELETE' });
      setNotice(`${document.filename} was removed from your knowledge base.`);
      await refreshKnowledge();
    } catch (err) {
      setKnowledgeError(friendlyError(err));
    } finally {
      setRemovingDocument('');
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

        <section className="mt-8 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-indigo-50 p-3 text-indigo-700"><FileText className="h-6 w-6" /></span>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Private PDF knowledge base</h2>
              <p className="mt-1 text-sm text-gray-600">
                Add PDFs for future chats. EduPulse stores account-scoped text passages and retrieves relevant passages for your account only.
              </p>
            </div>
          </div>
          <form onSubmit={addPdf} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex-1 text-sm font-medium text-gray-700">
              PDF file (20 MB max)
              <input
                key={fileInputKey}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(event) => setSelectedPdf(event.target.files?.[0] || null)}
                disabled={uploading}
                className="mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm"
              />
            </label>
            <button type="submit" disabled={!selectedPdf || uploading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {uploading ? 'Indexing PDF...' : 'Add to knowledge base'}
            </button>
          </form>
          {knowledgeError && <p role="alert" className="mt-3 text-sm text-red-700">{knowledgeError}</p>}
          <div className="mt-4 border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-800">Your PDFs</h3>
            {knowledgeLoading ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading files...</p>
            ) : documents.length === 0 ? (
              <p className="mt-2 text-sm text-gray-500">No PDFs added yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-gray-100">
                {documents.map((document) => (
                  <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-gray-400" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-800">{document.filename}</p>
                        <p className="text-xs text-gray-500">{document.chunkCount} searchable passages</p>
                      </div>
                    </div>
                    <button type="button" onClick={() => removePdf(document)} disabled={removingDocument === document.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                      {removingDocument === document.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Only relevant passages are sent to your selected AI provider during chat. This is separate from conversational memories; removing a file deletes its indexed text. Scanned PDFs without selectable text are not supported yet.
          </p>
        </section>

        <aside className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950">
          <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5" /> Your data and permissions</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-blue-900">
            <li>Connections are per signed-in user and can be disconnected here.</li>
            <li>The assistant is restricted to read-only app tools; it cannot edit, delete, or share files. It can draft an email, but the email is sent from your Gmail only when you review it and click Send.</li>
            <li>When you ask about a connected app, relevant results are sent to your selected AI provider. Only connect accounts you are comfortable using this way.</li>
            <li>Notion is read-only, and uploaded PDF passages are retrieved only for your signed-in account.</li>
            <li>In chat, enable connected-app tools with <code>/tools</code> for messages that should search Gmail, Drive, Sheets, or Notion.</li>
          </ul>
        </aside>
      </main>
    </div>
  );
}
