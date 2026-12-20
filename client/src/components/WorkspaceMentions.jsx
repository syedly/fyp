// "@" pins in the chat composer: the suggestion menu, the removable chips above the input, and the
// read-only references shown on sent messages.
import { FolderOpen, Loader2, Pin, X } from 'lucide-react';
import { SOURCE_LABELS, TYPE_LABELS } from '../lib/workspace';
import { ArtifactTypeIcon } from './WorkspaceBadges';

export function MentionMenu({
  query, results, loading, error, activeIndex, onHover, onPick, onBrowse, pinnedIds,
}) {
  return (
    <div
      role="listbox"
      id="workspace-mention-menu"
      aria-label="Pin a Workspace item"
      className="absolute bottom-12 left-0 z-20 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
    >
      <p className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
        {query ? <>Workspace items matching <strong>{query}</strong></> : 'Pin a Workspace item to this message'}
      </p>
      <div className="max-h-64 overflow-y-auto">
        {loading && !results.length && (
          <p className="flex items-center gap-2 px-3 py-3 text-sm text-slate-500">
            <Loader2 size={14} className="animate-spin" /> Searching your Workspace…
          </p>
        )}
        {error && <p className="px-3 py-3 text-sm text-red-600">{error}</p>}
        {!loading && !error && !results.length && (
          <p className="px-3 py-3 text-sm text-slate-500">
            {query ? 'No Workspace items match.' : 'Your Workspace is empty. Save a reply or upload a file first.'}
          </p>
        )}
        {results.map((artifact, index) => {
          const pinned = pinnedIds.includes(String(artifact._id));
          return (
            <button
              key={artifact._id}
              id={`workspace-mention-${index}`}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => onHover(index)}
              onClick={() => onPick(artifact)}
              className={`flex w-full items-center gap-3 px-3 py-2 text-left ${index === activeIndex ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}
            >
              <ArtifactTypeIcon type={artifact.type} className="shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-800">{artifact.title}</span>
                <span className="block text-xs text-slate-500">
                  {TYPE_LABELS[artifact.type]} · v{artifact.version} · {artifact.owner ? `Shared by ${artifact.owner.name}` : SOURCE_LABELS[artifact.source]}
                  {artifact.originalFilename ? ` · ${artifact.originalFilename}` : ''}
                </span>
              </span>
              {pinned && <Pin size={14} className="shrink-0 text-indigo-600" aria-label="Already pinned" />}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onBrowse}
        className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-xs font-medium text-indigo-700 hover:bg-slate-50"
      >
        <FolderOpen size={14} /> Browse or upload in Workspace
      </button>
    </div>
  );
}

// Pins for the next message; each can be previewed or removed.
export function PinnedChips({ pins, onOpen, onRemove, disabled }) {
  if (!pins.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-2" aria-label="Pinned Workspace items">
      {pins.map((pin) => (
        <span key={pin.id} className="flex max-w-full items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 py-1 pl-2 pr-1 text-xs text-indigo-800">
          <Pin size={12} className="shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onOpen(pin.id)}
            className="flex min-w-0 items-center gap-1 hover:underline"
            title={`Preview ${pin.title}`}
          >
            <span className="max-w-36 truncate">{pin.title}</span>
            <span className="shrink-0 text-indigo-500">v{pin.version}</span>
          </button>
          <button
            type="button"
            onClick={() => onRemove(pin.id)}
            disabled={disabled}
            className="rounded p-0.5 hover:bg-indigo-100 disabled:opacity-40"
            aria-label={`Unpin ${pin.title}`}
          >
            <X size={12} />
          </button>
        </span>
      ))}
    </div>
  );
}

const ACTION_LABELS = { pinned: 'Pinned', created: 'Saved', updated: 'Updated' };

// Workspace items a sent message pinned (user) or saved and updated (assistant); each opens a preview.
export function MessageArtifacts({ refs, kind, onOpen, onDark = false }) {
  if (!refs?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {refs.map((ref) => (
        <button
          key={`${ref.id}-${ref.version}`}
          type="button"
          onClick={() => onOpen(ref.id)}
          className={`flex max-w-full items-center gap-1 rounded-md px-2 py-1 text-xs ${onDark
            ? 'bg-white/15 text-white hover:bg-white/25'
            : 'border border-slate-200 bg-white text-slate-700 hover:border-indigo-300'}`}
          title={`Preview ${ref.title} in your Workspace`}
        >
          {kind === 'pinned' ? <Pin size={12} aria-hidden="true" /> : <ArtifactTypeIcon type={ref.type} size={12} />}
          <span className="shrink-0 opacity-80">
            {kind === 'pinned' ? 'Pinned' : ref.type === 'file' && ref.action !== 'updated' ? 'File' : ACTION_LABELS[ref.action] || 'Saved'}:
          </span>
          <span className="max-w-40 truncate font-medium">{ref.title}</span>
          <span className="shrink-0 opacity-80">v{ref.version}</span>
        </button>
      ))}
    </div>
  );
}
