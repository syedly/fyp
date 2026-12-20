// A Workspace item opened from the Workspace page, the chat's Workspace drawer, or a chat reference:
// shows it, edits it in place (each saved change raises its version), downloads, and deletes it.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Download, ExternalLink, Loader2, MessageSquareText, Pencil, Pin, Save, Trash2, Users, X,
} from 'lucide-react';
import { friendlyError, publicMediaUrl } from '../lib/api';
import {
  ACCESS_LABELS, SOURCE_LABELS, deleteArtifact, downloadText, formatBytes, getArtifact, isImageArtifact,
  timeAgo, updateArtifact, workspacePath,
} from '../lib/workspace';
import ShareDialog from './ShareDialog';
import EducationalImageCard from './EducationalImageCard';
import MarkdownPreview from './MarkdownPreview';
import { ArtifactBadges, ArtifactTypeIcon } from './WorkspaceBadges';

const PLAIN_TEXT_TYPES = new Set(['text/csv', 'application/json', 'text/plain']);

function Body({ artifact }) {
  const content = artifact.content || '';
  if (isImageArtifact(artifact) && artifact.fileUrl) {
    const shortCaption = content.trim() && content.length <= 300;
    return (
      <>
        <EducationalImageCard key={artifact.fileUrl} imageUrl={artifact.fileUrl} caption={shortCaption ? content : artifact.title} />
        {content.trim() && !shortCaption && <MarkdownPreview content={content} className="mt-4" />}
      </>
    );
  }
  if (!content.trim()) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
        <ArtifactTypeIcon type="file" size={28} className="mx-auto mb-2 text-slate-400" />
        <p className="font-medium text-slate-800">{artifact.originalFilename || artifact.title}</p>
        <p className="mt-1">This file has no text preview here. Open it to view it, or pin it in chat to ask about it.</p>
        {artifact.fileUrl && (
          <a
            href={publicMediaUrl(artifact.fileUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <ExternalLink size={14} /> Open file
          </a>
        )}
      </div>
    );
  }
  const plain = PLAIN_TEXT_TYPES.has(artifact.mimeType) || (artifact.type === 'code' && !content.includes('```'));
  const madeFile = artifact.type === 'file' && /pdf|wordprocessingml/.test(artifact.mimeType || '');
  if (madeFile) {
    return (
      <>
        <p className="mb-3 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
          This is the text of the {artifact.mimeType.includes('pdf') ? 'PDF' : 'Word'} file. Download it for the formatted file.
        </p>
        <MarkdownPreview content={content} />
      </>
    );
  }
  if (plain) {
    return (
      <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-slate-900 p-4 text-xs leading-relaxed text-slate-100">
        {content}
      </pre>
    );
  }
  return <MarkdownPreview content={content} />;
}

export default function ArtifactPreview({
  artifactId, onClose, onChanged, onDeleted, onOpenChat, onPin, showWorkspaceLink = false,
}) {
  const [artifact, setArtifact] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', content: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [sharing, setSharing] = useState(false);
  const closeRef = useRef(null);

  useEffect(() => {
    let active = true;
    setArtifact(null);
    setLoadError('');
    setEditing(false);
    setError('');
    getArtifact(artifactId)
      .then((item) => { if (active) setArtifact(item); })
      .catch((requestError) => {
        if (!active) return;
        setLoadError(requestError.status === 404
          ? 'This Workspace item no longer exists.'
          : friendlyError(requestError));
      });
    return () => { active = false; };
  }, [artifactId, reloadKey]);

  useEffect(() => {
    closeRef.current?.focus();
  }, [artifactId]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape' || document.querySelector('[aria-label="Close expanded visual"], #share-dialog-title')) return;
      if (editing) setEditing(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, onClose]);

  // Files, whether uploaded or made by the assistant, are read-only apart from their name.
  const isFile = artifact?.type === 'file';
  const isOwner = !artifact?.access || artifact.access === 'owner';
  const canEdit = isOwner || artifact?.access === 'edit';

  const startEditing = () => {
    setDraft({ title: artifact.title, content: artifact.content || '' });
    setError('');
    setNotice('');
    setEditing(true);
  };

  const save = async (event) => {
    event.preventDefault();
    const changes = {};
    const title = draft.title.trim();
    if (!title) return setError('Add a title.');
    if (title !== artifact.title) changes.title = title;
    if (!isFile && draft.content !== (artifact.content || '')) changes.content = draft.content;
    if (!Object.keys(changes).length) return setEditing(false);
    setBusy('save');
    setError('');
    try {
      const updated = await updateArtifact(artifact._id, { ...changes, expectedVersion: artifact.version });
      setArtifact(updated);
      setEditing(false);
      setNotice(`Saved as v${updated.version}.`);
      onChanged?.(updated);
    } catch (requestError) {
      setError(requestError.code === 'ARTIFACT_VERSION_CONFLICT'
        ? 'This item changed since you opened it (perhaps the AI updated it). Reload to see the latest version, then edit again.'
        : friendlyError(requestError));
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${artifact.title}" from your Workspace? Chats that refer to it will stop showing it.`)) return;
    setBusy('delete');
    setError('');
    try {
      const result = await deleteArtifact(artifact._id);
      onDeleted?.(String(artifact._id), result.warning || '');
      onClose();
    } catch (requestError) {
      setError(friendlyError(requestError));
      setBusy('');
    }
  };

  const fileUrl = artifact?.fileUrl ? publicMediaUrl(artifact.fileUrl) : '';
  const downloadsFile = Boolean(fileUrl) && (isFile || isImageArtifact(artifact));
  const canDownloadText = artifact && !downloadsFile && (artifact.content || '').trim();

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !editing) onClose(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="artifact-preview-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
          {artifact && <ArtifactTypeIcon type={artifact.type} size={20} className="mt-1 shrink-0 text-slate-500" />}
          <div className="min-w-0 flex-1">
            <h2 id="artifact-preview-title" className="break-words text-lg font-semibold text-slate-900">
              {artifact?.title || (loadError ? 'Workspace item' : 'Loading…')}
            </h2>
            {artifact && (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <ArtifactBadges artifact={artifact} />
                <span>Updated {timeAgo(artifact.updatedAt)}</span>
                {!isOwner && artifact.owner && (
                  <span>Shared by {artifact.owner.name} ({artifact.owner.email}) · {ACCESS_LABELS[artifact.access]}</span>
                )}
                {artifact.originalFilename && (
                  <span className="truncate">{artifact.originalFilename}{artifact.fileSize ? ` · ${formatBytes(artifact.fileSize)}` : ''}</span>
                )}
              </div>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
            aria-label="Close preview"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loadError && (
            <div role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{loadError}</div>
          )}
          {!artifact && !loadError && (
            <div className="flex items-center justify-center gap-2 py-12 text-slate-500">
              <Loader2 size={18} className="animate-spin" /> Loading…
            </div>
          )}
          {artifact && !editing && <Body artifact={artifact} />}
          {artifact && editing && (
            <form id="artifact-edit-form" onSubmit={save} className="space-y-3">
              <label className="block text-sm font-medium text-slate-700">
                Title
                <input
                  value={draft.title}
                  onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                  maxLength={160}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"
                />
              </label>
              {isFile ? (
                <p className="text-xs text-slate-500">Files are read-only; you can rename them.</p>
              ) : (
                <label className="block text-sm font-medium text-slate-700">
                  Content (Markdown)
                  <textarea
                    value={draft.content}
                    onChange={(event) => setDraft((current) => ({ ...current, content: event.target.value }))}
                    maxLength={100000}
                    rows={16}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-mono text-xs leading-relaxed"
                  />
                </label>
              )}
              <p className="text-xs text-slate-500">Saving updates this item in place as v{artifact.version + 1}.</p>
            </form>
          )}
          {error && (
            <div role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
              {error.startsWith('This item changed') && (
                <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="ml-2 font-semibold underline">
                  Reload
                </button>
              )}
            </div>
          )}
          {notice && !editing && <p role="status" className="mt-3 text-sm text-emerald-700">{notice}</p>}
        </div>

        {artifact && (
          <footer className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-3">
            {editing ? (
              <>
                <button
                  type="submit"
                  form="artifact-edit-form"
                  disabled={busy === 'save'}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
                </button>
                <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
                  Cancel
                </button>
              </>
            ) : (
              <>
                {canEdit && (
                  <button type="button" onClick={startEditing} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <Pencil size={14} /> {isFile ? 'Rename' : 'Edit'}
                  </button>
                )}
                {isOwner && (
                  <button type="button" onClick={() => setSharing(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <Users size={14} /> Share{artifact.sharedWith?.length ? ` (${artifact.sharedWith.length})` : ''}
                  </button>
                )}
                {canDownloadText ? (
                  <button type="button" onClick={() => downloadText(artifact)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <Download size={14} /> Download
                  </button>
                ) : downloadsFile && (
                  <a
                    href={fileUrl}
                    download={artifact.originalFilename || true}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    <Download size={14} /> Download
                  </a>
                )}
                {onPin && (
                  <button type="button" onClick={() => { onPin(artifact); onClose(); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <Pin size={14} /> Pin to chat
                  </button>
                )}
                {isOwner && artifact.threadId && onOpenChat && (
                  <button type="button" onClick={() => onOpenChat(String(artifact.threadId))} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <MessageSquareText size={14} /> Open {artifact.source === 'schedule' ? 'schedule chat' : 'source chat'}
                  </button>
                )}
                {showWorkspaceLink && (
                  <Link to={workspacePath(artifact._id)} onClick={onClose} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-indigo-700 hover:bg-indigo-50">
                    <ExternalLink size={14} /> Open in Workspace
                  </Link>
                )}
                <span className="flex-1" />
                <span className="hidden text-xs text-slate-400 sm:inline">{SOURCE_LABELS[artifact.source]} item</span>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => void remove()}
                    disabled={busy === 'delete'}
                    className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {busy === 'delete' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete
                  </button>
                )}
              </>
            )}
          </footer>
        )}
      </section>
      {sharing && artifact && (
        <ShareDialog
          artifact={artifact}
          onClose={() => setSharing(false)}
          onChanged={(updated) => {
            setArtifact((current) => ({ ...current, sharedWith: updated.sharedWith }));
            onChanged?.({ ...artifact, sharedWith: updated.sharedWith });
          }}
        />
      )}
    </div>,
    document.body,
  );
}
