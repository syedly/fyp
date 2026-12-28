/**
 * AI Site Studio (students): a full-screen, Lovable-style editor for the student's personal static website.
 * Left: the AI conversation (requests and what changed, live progress while the AI works, quick edits), version
 * history, and site settings. Right: the canvas, a sandboxed preview of the draft with Desktop / Mobile views.
 * Nothing goes live until an administrator approves the exact submitted version. The general Feham AI chat can
 * change the site too; this page shows its new draft as soon as it is saved ("feham:site-updated").
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Check, Database, ExternalLink, Globe, History, Inbox, Loader2, MessageSquare, Monitor, PenLine, RefreshCw,
  RotateCcw, Send, Settings2, ShieldAlert, Smartphone, Sparkles, Trash2,
} from 'lucide-react';
import SitePreviewFrame from '../components/SitePreviewFrame';
import { friendlyError } from '../lib/api';
import * as studio from '../lib/siteStudio';

const QUICK_EDITS = [
  'Dark mode portfolio',
  'Show top quizzes first',
  'Add a blog spotlight',
  'Add an About page',
  'Add a contact form',
  'Make it more colourful and playful',
];
const SOURCE_LABEL = { starter: 'Starter template', ai: 'AI edit', sync: 'LMS data synced', restore: 'Restored' };

function ago(value) {
  const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return new Date(value).toLocaleDateString();
}

function StatusBadge({ site }) {
  if (!site) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${studio.STATUS_TONE[site.status] || ''}`}>
      {site.status === 'published' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
      {studio.statusLabel(site)}
    </span>
  );
}

/**
 * The site's address and whether it is live. "Local link" while the address is this computer (localhost), "Live
 * link" once the site is served from a real domain. The link opens only when an approved version is online.
 */
function SiteLinkBar({ site, config, page }) {
  const [copied, setCopied] = useState(false);
  const url = studio.siteUrl(site, config, page);
  const local = studio.isLocalUrl(url);
  const state = site.status === 'suspended'
    ? { dot: 'bg-red-500', text: 'Offline (suspended)', tone: 'text-red-700' }
    : site.isLive
      ? { dot: 'bg-emerald-500', text: 'Live', tone: 'text-emerald-700' }
      : { dot: 'bg-slate-400', text: 'Not live yet', tone: 'text-slate-600' };
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 bg-white px-4 py-1.5 text-sm">
      <span className={`inline-flex items-center gap-1.5 font-semibold ${state.tone}`}>
        <span className={`h-2 w-2 rounded-full ${state.dot} ${site.isLive ? 'animate-pulse' : ''}`} aria-hidden="true" />
        {state.text}
      </span>
      <span className="text-slate-500">{local ? 'Local link' : 'Live link'}:</span>
      {site.isLive
        ? <a href={url} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-teal-700 hover:underline">{url}</a>
        : <span className="break-all text-slate-400">{url}</span>}
      <button type="button" onClick={copy} className="rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-100">{copied ? 'Copied' : 'Copy'}</button>
      {site.isLive && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-teal-700 hover:bg-teal-50">
          <ExternalLink className="h-3 w-3" /> Open
        </a>
      )}
      <span className="text-xs text-slate-400">
        {!site.isLive && site.status !== 'suspended' && 'This address works once an administrator approves your site.'}
        {site.isLive && local && 'Works on this computer; it becomes a public link when the site is hosted on a domain.'}
        {site.isLive && !local && 'Anyone with the link can open it.'}
      </span>
    </div>
  );
}

/** Messages visitors sent through the site's contact form (plain text, owner only). */
function MessagesPanel() {
  const [messages, setMessages] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setMessages((await studio.listSiteMessages()).messages);
      setError('');
    } catch (err) {
      setError(friendlyError(err));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  async function remove(id) {
    if (!window.confirm('Delete this message? This cannot be undone.')) return;
    try {
      await studio.deleteSiteMessage(id);
      setMessages((list) => list.filter((m) => m.id !== id));
    } catch (err) {
      setError(friendlyError(err));
    }
  }
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
      <p className="text-xs text-slate-500">Messages from the contact form on your live site. Ask the AI to “add a contact form” to get one.</p>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-red-700">{error}</p>}
      {!messages && !error && <p className="flex items-center gap-2 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
      {messages && !messages.length && <p className="text-slate-500">No messages yet.</p>}
      {messages?.map((m) => (
        <article key={m.id} className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-[#14332f]">{m.name}</p>
              {m.email && <a href={`mailto:${m.email}`} className="break-all text-xs text-teal-700 hover:underline">{m.email}</a>}
              <p className="text-[11px] text-slate-400">{ago(m.createdAt)}{m.page ? ` · from /${m.page}` : ''}</p>
            </div>
            <button type="button" onClick={() => remove(m.id)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete message from ${m.name}`}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words text-slate-700">{m.message}</p>
        </article>
      ))}
    </div>
  );
}

/** The conversation, rebuilt from the saved versions (oldest first), so it survives reloads. */
function conversationFrom(history) {
  const turns = [];
  for (const version of [...(history || [])].reverse()) {
    if (version.source === 'ai') {
      turns.push({ key: `${version.id}-q`, role: 'user', text: version.promptUsed });
      turns.push({ key: `${version.id}-a`, role: 'assistant', text: version.aiSummary, versionNumber: version.versionNumber, warnings: version.warningCount, at: version.createdAt });
    } else {
      turns.push({ key: version.id, role: 'system', text: `v${version.versionNumber} · ${SOURCE_LABEL[version.source] || version.source}`, at: version.createdAt });
    }
  }
  return turns;
}

export default function SiteStudio() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [tab, setTab] = useState('chat');
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [progress, setProgress] = useState([]);
  const [chatError, setChatError] = useState('');
  const [device, setDevice] = useState('desktop');
  const [activePage, setActivePage] = useState(''); // '' = home page, otherwise a page slug
  const [reloadKey, setReloadKey] = useState(0);
  const [flash, setFlash] = useState('');
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [slugDraft, setSlugDraft] = useState('');
  const [slugMessage, setSlugMessage] = useState('');
  const chatEndRef = useRef(null);
  const inputRef = useRef(null);
  const runningRef = useRef(false);

  const show = useCallback((state, message) => {
    setData(state);
    setSlugDraft(state.site.slug);
    setReloadKey((k) => k + 1);
    if (message) {
      setFlash(message);
      window.setTimeout(() => setFlash(''), 4000);
    }
  }, []);

  const load = useCallback(async (message) => {
    try {
      show(await studio.getStudio(), message);
      setLoadError(null);
    } catch (error) {
      setLoadError(error);
    }
  }, [show]);

  useEffect(() => { load(); }, [load]);

  // The general Feham AI chat saved a new draft of this site: show it now.
  useEffect(() => {
    const onUpdated = (event) => {
      if (runningRef.current) return;
      const version = event.detail?.versionNumber;
      load(version ? `The Feham AI chat saved version ${version}.` : 'Your site was updated from the Feham AI chat.');
    };
    window.addEventListener('feham:site-updated', onUpdated);
    return () => window.removeEventListener('feham:site-updated', onUpdated);
  }, [load]);

  const conversation = useMemo(() => conversationFrom(data?.history), [data?.history]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [conversation.length, progress.length, running]);

  const site = data?.site;
  const config = data?.config;
  const quota = config?.quota;
  const aiReady = Boolean(config?.aiEnabled) && site?.status !== 'suspended' && (quota?.remaining ?? 1) > 0;
  const liveUrl = site?.isLive ? studio.siteUrl(site, config) : null;
  const draftIsSubmitted = site?.status === 'pending_approval' && site.submittedVersionId === site.draftVersionId;
  const draftIsLive = site?.draftVersionId && site.draftVersionId === site.publishedVersionId;
  const canSubmit = site && site.status !== 'suspended' && !draftIsSubmitted && !(draftIsLive && site.status === 'published');

  async function runEdit(text) {
    const request = text.trim();
    if (!request || running || !aiReady) return;
    setRunning(true);
    runningRef.current = true;
    setPendingPrompt(request);
    setProgress([]);
    setChatError('');
    setPrompt('');
    setTab('chat');
    try {
      const { edit, state } = await studio.aiEditStream(request, (event) => setProgress((steps) => [...steps, event]));
      show(state, `Version ${edit.versionNumber} saved${edit.attempts > 1 ? ' (the AI fixed its first draft)' : ''}.`);
    } catch (error) {
      setChatError(friendlyError(error));
      setPrompt(request);
    } finally {
      setRunning(false);
      runningRef.current = false;
      setPendingPrompt('');
      setProgress([]);
    }
  }

  async function act(name, call, message) {
    setBusy(name);
    setActionError('');
    try {
      show(await call(), message);
    } catch (error) {
      setActionError(friendlyError(error));
    } finally {
      setBusy('');
    }
  }

  async function saveSlug(event) {
    event.preventDefault();
    setSlugMessage('');
    setBusy('slug');
    try {
      show(await studio.updateSlug(slugDraft.trim().toLowerCase()), 'Address saved.');
      setSlugMessage('Saved.');
    } catch (error) {
      setSlugMessage(friendlyError(error));
    } finally {
      setBusy('');
    }
  }

  if (loadError) {
    const disabled = loadError.code === 'SITES_DISABLED';
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f7f6] p-6">
        <div className="feham-card max-w-md p-6 text-center">
          <Globe className="mx-auto mb-3 h-10 w-10 text-teal-600" aria-hidden="true" />
          <h1 className="text-xl font-bold text-[#14332f]">{disabled ? 'AI Site Studio is not available yet' : 'The studio could not load'}</h1>
          <p className="mt-2 text-sm text-slate-600">{disabled ? 'The university has not turned on student websites yet.' : friendlyError(loadError)}</p>
          <div className="mt-4 flex justify-center gap-2">
            <Link to="/dashboard" className="tdash-btn-ghost">Back to dashboard</Link>
            {!disabled && <button type="button" className="tdash-btn-primary" onClick={() => load()}>Try again</button>}
          </div>
        </div>
      </div>
    );
  }
  if (!data) {
    return <div className="flex min-h-screen items-center justify-center bg-[#f3f7f6] text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Opening your studio…</div>;
  }

  const draft = data.draft;
  const published = data.published;
  const pages = draft?.pages || [];
  const shownPage = pages.find((p) => p.slug === activePage) || null;
  const previewHtml = shownPage ? shownPage.previewHtml : draft?.previewHtml;

  return (
    <div className="flex min-h-screen flex-col bg-[#f3f7f6] lg:h-screen">
      {/* Top bar */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-4">
        <Link to="/dashboard" className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100" aria-label="Back to dashboard">
          <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Dashboard</span>
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-5 w-5 shrink-0 text-teal-600" aria-hidden="true" />
          <h1 className="truncate text-base font-bold text-[#14332f]">AI Site Studio</h1>
          <span className="hidden truncate text-sm text-slate-500 md:inline">/org/{site.slug}</span>
          <StatusBadge site={site} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Preview size">
            {[['desktop', Monitor, 'Desktop'], ['mobile', Smartphone, 'Mobile']].map(([key, Icon, label]) => (
              <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${device === key ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}>
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" title="Reload the preview" aria-label="Reload the preview" onClick={() => load()}>
            <RefreshCw className="h-4 w-4" />
          </button>
          {liveUrl && (
            <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm text-teal-700 hover:bg-teal-50">
              <ExternalLink className="h-4 w-4" /> View live
            </a>
          )}
          <button type="button" className="tdash-btn-primary" disabled={!canSubmit || Boolean(busy) || running}
            onClick={() => act('submit', studio.submitSite, config.autoApprove
              ? 'Published! Your live site now shows this version.'
              : 'Submitted. An administrator will review this exact version.')}>
            {busy === 'submit'
              ? (config.autoApprove ? 'Publishing…' : 'Submitting…')
              : draftIsSubmitted ? 'Submitted for approval' : config.autoApprove ? 'Publish now' : 'Submit for Approval'}
          </button>
        </div>
      </header>

      <SiteLinkBar site={site} config={config} page={shownPage ? shownPage.slug : ''} />
      {site.publishedVersionId && !draftIsLive && site.status !== 'pending_approval' && site.status !== 'suspended' && (
        <div role="status" className="border-b border-sky-200 bg-sky-50 px-4 py-1.5 text-sm text-sky-900">
          The canvas shows your draft v{draft?.versionNumber}; your live site still shows v{published?.versionNumber ?? '?'}.
          {' '}{config.autoApprove ? 'Click “Publish now” to put this version online.' : 'Submit it for approval to put it online.'}
        </div>
      )}

      {(site.reviewNote && ['rejected', 'suspended'].includes(site.status)) && (
        <div role="status" className={`flex items-start gap-2 border-b px-4 py-2 text-sm ${site.status === 'suspended' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p><strong>{site.status === 'suspended' ? 'Your site was suspended.' : studio.statusLabel(site)}:</strong> {site.reviewNote}</p>
        </div>
      )}
      {site.status === 'pending_approval' && (
        <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          Version {data.submitted?.versionNumber} is waiting for an administrator. Editing now withdraws that submission until you submit again.
        </div>
      )}
      {(flash || actionError) && (
        <div role={actionError ? 'alert' : 'status'} className={`border-b px-4 py-2 text-sm ${actionError ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {actionError || flash}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(340px,420px)_1fr]">
        {/* Left panel */}
        <aside className="flex min-h-[28rem] flex-col border-b border-slate-200 bg-white lg:min-h-0 lg:border-b-0 lg:border-r">
          <nav className="flex border-b border-slate-200 text-sm" aria-label="Studio panels">
            {[['chat', MessageSquare, 'AI chat'], ['history', History, 'History'], ['messages', Inbox, `Messages${config.messageCount ? ` (${config.messageCount})` : ''}`], ['settings', Settings2, 'Settings']].map(([key, Icon, label]) => (
              <button key={key} type="button" onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined}
                className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 font-medium ${tab === key ? 'border-b-2 border-teal-600 text-teal-700' : 'text-slate-500 hover:text-slate-700'}`}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </nav>

          {tab === 'chat' && (
            <>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
                <div className="rounded-xl bg-teal-50 p-3 text-sm text-teal-900">
                  Tell the AI how your site should look and what to show. Your quiz numbers, achievements and blog posts
                  always come from your verified Feham records, so they are always real.
                </div>
                {conversation.map((turn) => (turn.role === 'system' ? (
                  <p key={turn.key} className="text-center text-xs text-slate-400">{turn.text} · {ago(turn.at)}</p>
                ) : (
                  <div key={turn.key} className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${turn.role === 'user' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-800'}`}>
                      <p className="whitespace-pre-wrap break-words">{turn.text}</p>
                      {turn.role === 'assistant' && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          Version {turn.versionNumber} · {ago(turn.at)}{turn.warnings ? ` · ${turn.warnings} item(s) for the reviewer to check` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                )))}
                {running && (
                  <>
                    <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl bg-teal-600 px-3.5 py-2 text-sm text-white">{pendingPrompt}</div></div>
                    <div className="max-w-[85%] rounded-2xl bg-slate-100 px-3.5 py-2.5 text-sm text-slate-700">
                      <ul className="space-y-1">
                        {progress.map((step, index) => (
                          <li key={`${step.stage}-${index}`} className="flex items-start gap-2">
                            {index < progress.length - 1
                              ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              : <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-teal-600" />}
                            <span>{step.message}</span>
                          </li>
                        ))}
                        {!progress.length && <li className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" /> Starting…</li>}
                      </ul>
                    </div>
                  </>
                )}
                {chatError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{chatError}</p>}
                <div ref={chatEndRef} />
              </div>

              <form className="border-t border-slate-200 p-3" onSubmit={(event) => { event.preventDefault(); runEdit(prompt); }}>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {QUICK_EDITS.map((chip) => (
                    <button key={chip} type="button" className="feham-chip text-xs" disabled={!aiReady || running} onClick={() => runEdit(chip)}>
                      {chip}
                    </button>
                  ))}
                </div>
                {!config.aiEnabled && <p className="mb-2 text-xs text-amber-700">AI editing is turned off right now. You can still sync your data, restore versions and submit.</p>}
                {config.aiEnabled && quota && quota.remaining <= 0 && <p className="mb-2 text-xs text-amber-700">You have used all your AI edits for now ({quota.perHour} per hour, {quota.perDay} per day).</p>}
                <div className="flex items-end gap-2">
                  <label htmlFor="studio-prompt" className="sr-only">Describe a change</label>
                  <textarea
                    id="studio-prompt" ref={inputRef} rows={2} value={prompt} maxLength={config.limits.promptChars}
                    onChange={(event) => setPrompt(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); runEdit(prompt); } }}
                    placeholder={running ? 'The AI is working on your site…' : 'Describe a change, e.g. "make the header bold and put my blog first"'}
                    disabled={!aiReady || running}
                    className="max-h-40 min-h-[2.75rem] flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200 disabled:bg-slate-50"
                  />
                  <button type="submit" className="tdash-btn-primary" disabled={!aiReady || running || !prompt.trim()} aria-label="Send to the AI">
                    {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>{prompt.length}/{config.limits.promptChars}{quota ? ` · ${quota.remaining} AI edit(s) left` : ''}</span>
                  <button type="button" className="inline-flex items-center gap-1 text-teal-700 hover:underline disabled:opacity-50" disabled={Boolean(busy) || running || site.status === 'suspended'}
                    onClick={() => act('sync', studio.syncLms, 'Your newest verified data is in a new draft version.')}>
                    <Database className="h-3 w-3" /> {busy === 'sync' ? 'Syncing…' : 'Sync LMS data'}
                  </button>
                </div>
              </form>
            </>
          )}

          {tab === 'history' && (
            <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
              {data.history.map((version) => {
                const isDraft = version.id === site.draftVersionId;
                const isLive = version.id === site.publishedVersionId;
                const isSubmitted = version.id === site.submittedVersionId;
                return (
                  <li key={version.id} className={`rounded-xl border p-3 text-sm ${isDraft ? 'border-teal-400 bg-teal-50/50' : 'border-slate-200'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#14332f]">v{version.versionNumber} · {SOURCE_LABEL[version.source] || version.source}</span>
                      <span className="text-xs text-slate-400">{ago(version.createdAt)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {isDraft && <span className="rounded bg-teal-600 px-1.5 text-[11px] font-semibold text-white">Draft</span>}
                      {isLive && <span className="rounded bg-emerald-600 px-1.5 text-[11px] font-semibold text-white">Live</span>}
                      {isSubmitted && <span className="rounded bg-amber-500 px-1.5 text-[11px] font-semibold text-white">Submitted</span>}
                      {version.warningCount > 0 && <span className="rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">{version.warningCount} to review</span>}
                    </div>
                    {version.promptUsed && <p className="mt-1.5 text-slate-700">“{version.promptUsed}”</p>}
                    {version.aiSummary && <p className="mt-1 text-slate-500">{version.aiSummary}</p>}
                    {!isDraft && (
                      <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline disabled:opacity-50"
                        disabled={Boolean(busy) || running || site.status === 'suspended'}
                        onClick={() => act(`restore-${version.id}`, () => studio.restoreVersion(version.id), `Version ${version.versionNumber} is your draft again.`)}>
                        <RotateCcw className="h-3 w-3" /> {busy === `restore-${version.id}` ? 'Restoring…' : 'Restore as draft'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {tab === 'messages' && <MessagesPanel />}

          {tab === 'settings' && (
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-sm">
              <form onSubmit={saveSlug} className="space-y-2">
                <label htmlFor="studio-slug" className="block font-semibold text-[#14332f]">Site address</label>
                <div className="flex items-center overflow-hidden rounded-xl border border-slate-300 focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-200">
                  <span className="bg-slate-50 px-2.5 py-2 text-slate-500">/org/</span>
                  <input id="studio-slug" value={slugDraft} onChange={(event) => setSlugDraft(event.target.value.toLowerCase())} maxLength={40}
                    className="min-w-0 flex-1 px-2 py-2 focus:outline-none" autoComplete="off" spellCheck={false} />
                </div>
                <p className="text-xs text-slate-500">Lower-case letters, numbers and single hyphens, 3–40 characters.</p>
                <div className="flex items-center gap-2">
                  <button type="submit" className="tdash-btn-primary" disabled={busy === 'slug' || slugDraft === site.slug}>{busy === 'slug' ? 'Saving…' : 'Save address'}</button>
                  {slugMessage && <span className="text-xs text-slate-600" role="status">{slugMessage}</span>}
                </div>
              </form>
              <div className="space-y-1">
                <p className="font-semibold text-[#14332f]">Public links</p>
                {liveUrl ? <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="block break-all text-teal-700 hover:underline">{liveUrl}</a>
                  : <p className="text-slate-500">Your site has no public link until an administrator approves a version.</p>}
                {config.subdomainUrl && site.isLive && <p className="break-all text-slate-500">Also: {config.subdomainUrl}</p>}
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-[#14332f]">What your site shows</p>
                <p className="text-slate-600">Your name, when you joined, the quizzes you created, your quiz results and success rate, achievements and your published blog posts, all taken from your Feham records. Never your email, roll number, grades or attendance.</p>
                <Link to="/blog" className="inline-flex items-center gap-1 text-teal-700 hover:underline"><PenLine className="h-3.5 w-3.5" /> Write blog posts</Link>
                <p className="text-xs text-slate-500">After new results or posts, use “Sync LMS data” to put them in a new draft.</p>
              </div>
              <div className="space-y-1 text-xs text-slate-500">
                <p>Limits: requests up to {config.limits.promptChars} characters; pages up to {Math.round(config.limits.htmlBytes / 1024)} KB HTML, {Math.round(config.limits.cssBytes / 1024)} KB CSS and {Math.round(config.limits.jsBytes / 1024)} KB JavaScript.</p>
                {quota && <p>AI edits: {quota.usedHour}/{quota.perHour} this hour, {quota.usedDay}/{quota.perDay} today.</p>}
              </div>
            </div>
          )}
        </aside>

        {/* Canvas */}
        <section className="flex min-h-[70vh] flex-col lg:min-h-0" aria-label="Site preview">
          <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-1.5" role="tablist" aria-label="Site pages">
            {[{ slug: '', title: 'Home' }, ...pages].map((page) => (
              <button key={page.slug || 'home'} type="button" role="tab" aria-selected={(shownPage?.slug || '') === page.slug}
                onClick={() => setActivePage(page.slug)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium ${(shownPage?.slug || '') === page.slug ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {page.title}{page.slug ? <span className="ml-1 opacity-70">/{page.slug}</span> : null}
              </button>
            ))}
            <span className="ml-auto whitespace-nowrap pl-2 text-[11px] text-slate-400">{1 + pages.length} of {1 + (config.limits.maxPages || 6)} pages · ask the AI to add one</span>
          </div>
          <div className="relative min-h-0 flex-1">
            <SitePreviewFrame html={previewHtml} title={`Your site (draft preview)${shownPage ? `: ${shownPage.title}` : ''}`} device={device} reloadKey={reloadKey} className="absolute inset-0" />
            {running && (
              <div className="pointer-events-none absolute inset-0 flex items-start justify-center bg-white/40 pt-10 backdrop-blur-[1px]">
                <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-teal-800 shadow-lg ring-1 ring-teal-200">
                  <Loader2 className="h-4 w-4 animate-spin" /> {progress[progress.length - 1]?.message || 'Building your new version…'}
                </div>
              </div>
            )}
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-1.5 text-xs text-slate-500">
            <span>Showing draft v{draft?.versionNumber} · {shownPage ? shownPage.title : 'Home'}{draft?.aiSummary ? ` · ${draft.aiSummary}` : ''}</span>
            <span>{published ? `Live: v${published.versionNumber}` : site.isLive ? 'This draft is live' : 'Not live yet'}</span>
          </footer>
        </section>
      </div>
    </div>
  );
}
