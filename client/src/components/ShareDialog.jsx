// Share a Workspace item with other EduPulse users: add someone by email as View or Edit, change their
// permission, or remove them. Only the owner sees this.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Trash2, UserPlus, Users, X } from 'lucide-react';
import { friendlyError } from '../lib/api';
import { ACCESS_LABELS, shareArtifact, unshareArtifact } from '../lib/workspace';

function PermissionToggle({ value, onChange, disabled }) {
  return (
    <div className="inline-flex shrink-0 overflow-hidden rounded-lg border border-slate-300 text-xs" role="group" aria-label="Permission">
      {['view', 'edit'].map((permission) => (
        <button
          key={permission}
          type="button"
          aria-pressed={value === permission}
          disabled={disabled}
          onClick={() => onChange(permission)}
          className={`px-3 py-1.5 font-medium ${value === permission ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
        >
          {permission === 'view' ? 'View' : 'Edit'}
        </button>
      ))}
    </div>
  );
}

export default function ShareDialog({ artifact, onClose, onChanged }) {
  const [shares, setShares] = useState(artifact.sharedWith || []);
  const [email, setEmail] = useState('');
  const [permission, setPermission] = useState('view');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applied = (updated, message) => {
    setShares(updated?.sharedWith || []);
    setNotice(message);
    setError('');
    if (updated) onChanged?.(updated);
  };

  const share = async (event) => {
    event.preventDefault();
    const address = email.trim();
    if (!address) return;
    setBusy('share');
    setNotice('');
    try {
      const result = await shareArtifact(artifact._id, address, permission);
      applied(result.artifact, `${result.created ? 'Shared with' : 'Updated'} ${result.share.name} (${result.share.email}): ${ACCESS_LABELS[result.share.permission]}.`);
      setEmail('');
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setBusy('');
    }
  };

  const change = async (entry, next) => {
    setBusy(entry.userId);
    try {
      const result = await shareArtifact(artifact._id, entry.email, next);
      applied(result.artifact, `${entry.email} now has ${ACCESS_LABELS[next].toLowerCase()} access.`);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setBusy('');
    }
  };

  const remove = async (entry) => {
    setBusy(entry.userId);
    try {
      const result = await unshareArtifact(artifact._id, entry.userId);
      applied(result.artifact, `${entry.email} can no longer open this item.`);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setBusy('');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="share-dialog-title" className="w-full max-w-md rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="share-dialog-title" className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Users size={18} aria-hidden="true" /> Share
            </h2>
            <p className="mt-0.5 truncate text-sm text-slate-500">{artifact.title}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close sharing">
            <X size={18} />
          </button>
        </header>

        <form onSubmit={share} className="space-y-3 px-5 py-4">
          <label className="block text-sm font-medium text-slate-700" htmlFor="share-email">Add people by email</label>
          <div className="flex gap-2">
            <input
              id="share-email"
              ref={inputRef}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
              maxLength={254}
              required
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
            <PermissionToggle value={permission} onChange={setPermission} disabled={busy === 'share'} />
          </div>
          <button
            type="submit"
            disabled={busy === 'share' || !email.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {busy === 'share' ? <Loader2 size={15} className="animate-spin" /> : <UserPlus size={15} />} Share
          </button>
          <p className="text-xs text-slate-500">
            They need an EduPulse account. <strong>View</strong>: open, download, pin with @, and attach to email.{' '}
            <strong>Edit</strong>: also change it (each change saves a new version).
          </p>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
        </form>

        <div className="border-t border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-800">People with access</h3>
          {shares.length ? (
            <ul className="mt-2 space-y-2">
              {shares.map((entry) => (
                <li key={entry.userId} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-700" title={entry.email}>{entry.email}</span>
                  <PermissionToggle value={entry.permission} onChange={(next) => void change(entry, next)} disabled={Boolean(busy)} />
                  <button
                    type="button"
                    onClick={() => void remove(entry)}
                    disabled={Boolean(busy)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                    aria-label={`Stop sharing with ${entry.email}`}
                    title="Remove"
                  >
                    {busy === entry.userId ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Only you can open this item.</p>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
