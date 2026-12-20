// The Workspace: everything the AI saved and every file the user uploaded, with tabs, search,
// drag-and-drop upload, and a preview. Used by the Workspace page and the chat's Workspace drawer.
import { useEffect, useRef, useState } from 'react';
import { Loader2, Pin, Search, Upload, Users } from 'lucide-react';
import { friendlyError, publicMediaUrl } from '../lib/api';
import {
  MAX_UPLOAD_BYTES, UPLOAD_ACCEPT, WORKSPACE_TABS, formatBytes, isImageArtifact, listArtifacts,
  timeAgo, uploadArtifact,
} from '../lib/workspace';
import ArtifactPreview from './ArtifactPreview';
import ShareDialog from './ShareDialog';
import { ArtifactBadges, ArtifactTypeIcon } from './WorkspaceBadges';

const ACCEPTED = new Set(UPLOAD_ACCEPT.split(',').map((extension) => extension.slice(1)));

function ArtifactCard({ artifact, onOpen, onPin, onShare, compact }) {
  const isOwner = !artifact.access || artifact.access === 'owner';
  const image = isImageArtifact(artifact) && artifact.fileUrl;
  return (
    <div className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-indigo-300 hover:shadow">
      <button type="button" onClick={() => onOpen(String(artifact._id))} className="flex flex-1 flex-col text-left">
        {image && !compact && (
          <img
            src={publicMediaUrl(artifact.fileUrl)}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-32 w-full bg-slate-100 object-cover"
          />
        )}
        <span className="flex flex-1 flex-col gap-2 p-3">
          <span className="flex items-start gap-2">
            <ArtifactTypeIcon type={artifact.type} className="mt-0.5 shrink-0 text-slate-500" />
            <span className="line-clamp-2 text-sm font-medium text-slate-900">{artifact.title}</span>
          </span>
          <ArtifactBadges artifact={artifact} />
          <span className="mt-auto text-xs text-slate-500">
            {!isOwner && artifact.owner ? `From ${artifact.owner.name} · ` : ''}
            {artifact.originalFilename ? `${formatBytes(artifact.fileSize)} · ` : ''}Updated {timeAgo(artifact.updatedAt)}
          </span>
        </span>
      </button>
      <span className="absolute right-2 top-2 flex gap-1">
        {isOwner && (
          <button
            type="button"
            onClick={() => onShare(artifact)}
            className="rounded-lg bg-white/90 p-1.5 text-slate-500 shadow-sm hover:text-indigo-700"
            aria-label={`Share ${artifact.title}`}
            title="Share"
          >
            <Users size={14} />
          </button>
        )}
        {onPin && (
          <button
            type="button"
            onClick={() => onPin(artifact)}
            className="rounded-lg bg-white/90 p-1.5 text-slate-500 shadow-sm hover:text-indigo-700"
            aria-label={`Pin ${artifact.title} to the chat`}
            title="Pin to chat"
          >
            <Pin size={14} />
          </button>
        )}
      </span>
    </div>
  );
}

export default function WorkspaceBrowser({
  selectedId, onSelect, onOpenChat, onPin, onItemChanged, onItemDeleted, compact = false, showWorkspaceLink = false,
}) {
  const [tabId, setTabId] = useState('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState('');
  const [dragging, setDragging] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [ownSelection, setOwnSelection] = useState(null);
  const [sharingItem, setSharingItem] = useState(null);
  const fileInputRef = useRef(null);
  const dragDepth = useRef(0);
  const tab = WORKSPACE_TABS.find(({ id }) => id === tabId) || WORKSPACE_TABS[0];
  const current = onSelect ? selectedId : ownSelection;
  const select = onSelect || setOwnSelection;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        setItems(await listArtifacts({ ...tab.filter, q: search, signal: controller.signal }));
        setError('');
      } catch (requestError) {
        if (requestError.name !== 'AbortError') setError(friendlyError(requestError));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, search ? 250 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tab, search, reloadKey]);

  const upload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length || uploading) return;
    setError('');
    setNotice('');
    const uploaded = [];
    for (const file of files.slice(0, 10)) {
      const extension = file.name.split('.').pop()?.toLowerCase() || '';
      if (!ACCEPTED.has(extension)) {
        setError(`${file.name}: upload a PDF, Word, PowerPoint, Excel, image, text, Markdown, CSV, or JSON file.`);
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setError(`${file.name}: files must be 20 MB or smaller.`);
        continue;
      }
      setUploading(file.name);
      try {
        uploaded.push(await uploadArtifact(file));
      } catch (requestError) {
        setError(`${file.name}: ${friendlyError(requestError)}`);
      }
    }
    setUploading('');
    if (uploaded.length) {
      setNotice(uploaded.length === 1 ? `Uploaded ${uploaded[0].title}.` : `Uploaded ${uploaded.length} files.`);
      if (!['all', 'files'].includes(tabId)) setTabId('files');
      setReloadKey((key) => key + 1);
    }
  };

  const changed = (artifact) => {
    setItems((list) => list.map((item) => (String(item._id) === String(artifact._id) ? { ...item, ...artifact, content: undefined } : item)));
    onItemChanged?.(artifact);
  };

  const deleted = (id, warning) => {
    setItems((list) => list.filter((item) => String(item._id) !== id));
    setNotice(warning || 'Deleted from your Workspace.');
    onItemDeleted?.(id, warning);
  };

  return (
    <div
      className="relative"
      onDragEnter={(event) => {
        if (!event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => { if (dragging) event.preventDefault(); }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void upload(event.dataTransfer.files);
      }}
    >
      <div className={`flex flex-col gap-3 ${compact ? '' : 'sm:flex-row sm:items-center'}`}>
        <label className="relative flex-1">
          <span className="sr-only">Search your Workspace</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={200}
            placeholder="Search titles, tags, files, and text…"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
        </label>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          className="hidden"
          onChange={(event) => {
            void upload(event.target.files);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={Boolean(uploading)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          {uploading ? `Uploading ${uploading}…` : 'Upload files'}
        </button>
      </div>

      <div className="mt-3 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Workspace sections">
        {WORKSPACE_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === tabId}
            onClick={() => setTabId(item.id)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${item.id === tabId
              ? 'bg-indigo-600 font-medium text-white'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
          <button type="button" className="ml-2 font-semibold" onClick={() => setError('')} aria-label="Dismiss error">×</button>
        </div>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-emerald-700">{notice}</p>}

      <div className="mt-4">
        {loading && !items.length ? (
          <div className="flex items-center justify-center gap-2 py-12 text-slate-500">
            <Loader2 size={18} className="animate-spin" /> Loading your Workspace…
          </div>
        ) : items.length ? (
          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'} ${loading ? 'opacity-60' : ''}`}>
            {items.map((artifact) => (
              <ArtifactCard key={artifact._id} artifact={artifact} onOpen={select} onPin={onPin} onShare={setSharingItem} compact={compact} />
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500 hover:border-indigo-300"
          >
            <Upload size={24} className="text-slate-400" />
            {search
              ? 'Nothing in this section matches your search.'
              : tabId === 'shared'
                ? 'Nothing has been shared with you yet. When someone shares a Workspace item with your email, it appears here.'
                : tabId === 'all'
                ? 'Your Workspace is empty. Drop files here, or ask the AI to save a reply to your Workspace.'
                : 'Nothing here yet. Drop files here or choose files to upload.'}
          </button>
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-50/90 text-sm font-medium text-indigo-800">
          Drop to upload to your Workspace
        </div>
      )}

      {sharingItem && (
        <ShareDialog
          artifact={sharingItem}
          onClose={() => setSharingItem(null)}
          onChanged={(updated) => changed({ ...sharingItem, sharedWith: updated.sharedWith })}
        />
      )}

      {current && (
        <ArtifactPreview
          artifactId={current}
          onClose={() => select(null)}
          onChanged={changed}
          onDeleted={deleted}
          onOpenChat={onOpenChat}
          onPin={onPin}
          showWorkspaceLink={showWorkspaceLink}
        />
      )}
    </div>
  );
}
