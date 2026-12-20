// An email the assistant drafted. Nothing is sent until the user clicks Send; they can edit it first.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check, Loader2, Mail, Paperclip, Pencil, Plus, Search, Send, X,
} from 'lucide-react';
import { useWorkspaceSearch } from '../lib/useWorkspaceSearch';
import { formatBytes } from '../lib/workspace';
import { formatDate } from './ui';

const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
// The server lets a send that never finished be retried after this long.
const STALE_SEND_MS = 5 * 60 * 1000;
const MAX_ATTACHMENTS = 5;

const toFields = (draft) => ({
  to: (draft.to || []).join(', '),
  cc: (draft.cc || []).join(', '),
  bcc: (draft.bcc || []).join(', '),
  subject: draft.subject || '',
  body: draft.body || '',
  attachments: draft.attachments || [],
});

// Workspace files (own or shared with the user) to add to the draft.
function AttachmentPicker({ chosen, onPick, onClose }) {
  const [query, setQuery] = useState('');
  const { results, loading, error } = useWorkspaceSearch(query, true);
  const files = results.filter((item) => item.fileUrl && !chosen.some(({ id }) => id === String(item._id)));
  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
      <div className="flex items-center gap-2">
        <Search size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your Workspace files…"
          aria-label="Search Workspace files to attach"
          autoFocus
          className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
        />
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close file search">
          <X size={13} />
        </button>
      </div>
      <div className="mt-1 max-h-40 overflow-y-auto">
        {loading && !files.length && <p className="px-1 py-2 text-xs text-slate-500">Searching…</p>}
        {error && <p className="px-1 py-2 text-xs text-red-600">{error}</p>}
        {!loading && !error && !files.length && (
          <p className="px-1 py-2 text-xs text-slate-500">No files found. Ask the assistant to make a PDF first, or upload one to your Workspace.</p>
        )}
        {files.map((item) => (
          <button
            key={item._id}
            type="button"
            onClick={() => onPick({
              id: String(item._id),
              title: item.title,
              filename: item.originalFilename || item.title,
              mimeType: item.mimeType || '',
              size: item.fileSize || 0,
            })}
            className="flex w-full items-center gap-2 rounded px-1 py-1.5 text-left text-xs hover:bg-white"
          >
            <Paperclip size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            <span className="shrink-0 text-slate-400">{item.fileSize ? formatBytes(item.fileSize) : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function AttachmentChips({ attachments, onRemove }) {
  if (!attachments.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5 px-3 pb-2" aria-label="Attachments">
      {attachments.map((file) => (
        <li key={file.id} className="flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 pl-2 pr-1 text-xs text-slate-700">
          <Paperclip size={12} className="shrink-0" aria-hidden="true" />
          <span className="max-w-48 truncate" title={file.title}>{file.filename || file.title}</span>
          {file.size > 0 && <span className="shrink-0 text-slate-400">{formatBytes(file.size)}</span>}
          {onRemove && (
            <button type="button" onClick={() => onRemove(file.id)} className="rounded p-0.5 hover:bg-slate-200" aria-label={`Remove ${file.filename || file.title}`}>
              <X size={12} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const addresses = (value) => value.split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean);

function Field({ label, children }) {
  return (
    <label className="block text-xs font-medium text-slate-600">
      {label}
      {children}
    </label>
  );
}

export default function EmailDraftCard({ draft, canSend, onSend }) {
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState(() => toFields(draft));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState(null);
  const [picking, setPicking] = useState(false);

  // A new version of the draft (saved, sent, or redrafted) replaces what is shown; edits stay until then.
  useEffect(() => {
    setFields(toFields(draft));
  }, [draft]);

  const sent = draft.status === 'sent';
  const stuck = draft.status === 'sending' && Date.now() - new Date(draft.attemptedAt || 0).getTime() < STALE_SEND_MS;
  const update = (name) => (event) => setFields((current) => ({ ...current, [name]: event.target.value }));

  const send = async () => {
    const reviewed = {
      to: addresses(fields.to),
      cc: addresses(fields.cc),
      bcc: addresses(fields.bcc),
      subject: fields.subject.trim(),
      body: fields.body.trim(),
      attachments: fields.attachments.map(({ id }) => id),
    };
    const invalid = [...reviewed.to, ...reviewed.cc, ...reviewed.bcc].find((address) => !ADDRESS.test(address));
    if (!reviewed.to.length) return setProblem({ message: 'Add at least one recipient.' });
    if (invalid) return setProblem({ message: `"${invalid}" is not a valid email address.` });
    if (!reviewed.body) return setProblem({ message: 'Write a message before sending.' });
    setSending(true);
    setProblem(null);
    const failure = await onSend(reviewed);
    setSending(false);
    if (failure) setProblem(failure);
    else setEditing(false);
  };

  const recipients = addresses(fields.to);
  return (
    <section className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800" aria-label="Email draft">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
        <p className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Mail size={14} aria-hidden="true" /> Email draft
        </p>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${sent
          ? 'bg-emerald-100 text-emerald-800'
          : draft.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}
        >
          {sent ? 'Sent' : draft.status === 'failed' ? 'Not sent' : sending || stuck ? 'Sending…' : 'Not sent yet'}
        </span>
      </header>

      {editing ? (
        <div className="space-y-2 px-3 py-2">
          <Field label="To">
            <input value={fields.to} onChange={update('to')} className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Cc">
              <input value={fields.cc} onChange={update('cc')} className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm" />
            </Field>
            <Field label="Bcc">
              <input value={fields.bcc} onChange={update('bcc')} className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm" />
            </Field>
          </div>
          <Field label="Subject">
            <input value={fields.subject} onChange={update('subject')} maxLength={250} className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm" />
          </Field>
          <Field label="Message">
            <textarea value={fields.body} onChange={update('body')} maxLength={20000} rows={8} className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm leading-relaxed" />
          </Field>
          <div>
            <p className="text-xs font-medium text-slate-600">Attachments</p>
            <div className="-mx-3 mt-1">
              <AttachmentChips
                attachments={fields.attachments}
                onRemove={(id) => setFields((current) => ({ ...current, attachments: current.attachments.filter((file) => file.id !== id) }))}
              />
            </div>
            {picking ? (
              <AttachmentPicker
                chosen={fields.attachments}
                onClose={() => setPicking(false)}
                onPick={(file) => {
                  setFields((current) => ({ ...current, attachments: [...current.attachments, file].slice(0, MAX_ATTACHMENTS) }));
                  setPicking(false);
                }}
              />
            ) : fields.attachments.length < MAX_ATTACHMENTS && (
              <button type="button" onClick={() => setPicking(true)} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline">
                <Plus size={12} /> Attach a Workspace file
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <dl className="space-y-0.5 px-3 py-2 text-xs text-slate-600">
            <div><dt className="inline font-medium text-slate-700">To: </dt><dd className="inline break-all">{fields.to}</dd></div>
            {fields.cc && <div><dt className="inline font-medium text-slate-700">Cc: </dt><dd className="inline break-all">{fields.cc}</dd></div>}
            {fields.bcc && <div><dt className="inline font-medium text-slate-700">Bcc: </dt><dd className="inline break-all">{fields.bcc}</dd></div>}
            <div><dt className="inline font-medium text-slate-700">Subject: </dt><dd className="inline">{fields.subject || '(no subject)'}</dd></div>
          </dl>
          <p className="max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-slate-100 px-3 py-2 text-sm leading-relaxed">
            {fields.body}
          </p>
          <AttachmentChips attachments={fields.attachments} />
        </>
      )}

      {(problem || (draft.status === 'failed' && draft.error)) && (
        <p role="alert" className="px-3 pb-2 text-xs text-red-600">
          {problem?.message || draft.error}{' '}
          {problem?.code === 'GMAIL_NOT_CONNECTED' && (
            <Link to="/integrations" className="font-medium underline">Connect Gmail</Link>
          )}
        </p>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-2">
        {sent ? (
          <p className="flex items-center gap-1 text-xs text-emerald-700">
            <Check size={14} /> Sent from your Gmail{draft.sentAt ? ` · ${formatDate(draft.sentAt)}` : ''}
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void send()}
              disabled={!canSend || sending || stuck}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {sending || stuck ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              {sending || stuck ? 'Sending…' : `Send to ${recipients.length === 1 ? recipients[0] : `${recipients.length} recipients`}`}
            </button>
            <button
              type="button"
              onClick={() => setEditing((current) => !current)}
              disabled={sending}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Pencil size={13} /> {editing ? 'Done editing' : 'Edit'}
            </button>
            <span className="text-[11px] text-slate-500">
              {canSend ? 'Sends from your connected Gmail.' : 'You can send once the reply is saved.'}
            </span>
          </>
        )}
      </footer>
    </section>
  );
}
