import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { friendlyError } from '../lib/api';
import { removePhoto, uploadPhoto, usePhoto } from '../lib/photoStore';
import { Modal } from './admin/AcademicUI';
import UserAvatar, { initials } from './UserAvatar';

/**
 * Add, change or remove a profile photo. With `id`: saved at once (`own` = the signed-in person). Without `id` (the
 * account does not exist yet): `onPick(file)` hands the picture to the form, which uploads it after saving.
 */
export default function PhotoEditor({ id, name, own = false, onPick, picked = null }) {
  const { user } = useAuth();
  const url = usePhoto(id, user?._id || user?.id);
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { bad, text }
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!picked) { setPreview(''); return undefined; }
    const address = URL.createObjectURL(picked);
    setPreview(address);
    return () => URL.revokeObjectURL(address);
  }, [picked]);

  async function run(work, done) {
    setBusy(true); setNote(null);
    try { await work(); setNote({ text: done }); } catch (e) { setNote({ bad: true, text: friendlyError(e) }); } finally { setBusy(false); }
  }
  function choose(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (!file) return;
    if (id) run(() => uploadPhoto(id, file, { own }), 'Photo saved');
    else onPick?.(file);
  }
  const has = id ? !!url : !!picked;
  return (
    <div className="photo-edit">
      {id
        ? <UserAvatar id={id} name={name} className="user-av is-large" size={320} />
        : <span className={`user-av is-large ${preview ? 'has-photo' : ''}`} aria-hidden="true">{preview ? <img className="user-photo" src={preview} alt="" /> : initials(name)}</span>}
      <div className="min-w-0">
        <div className="photo-edit-actions">
          <button type="button" className="tdash-btn-primary" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Camera className="w-4 h-4" aria-hidden="true" />} {busy ? 'Saving…' : has ? 'Change photo' : 'Add photo'}
          </button>
          {has && (
            <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => (id ? run(() => removePhoto(id, { own }), 'Photo removed') : onPick?.(null))}>
              <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove
            </button>
          )}
        </div>
        <p className="tdash-muted text-xs mt-2">JPEG, PNG or WebP. A clear picture of the face works best.</p>
        <p className={`text-xs mt-1 ${note?.bad ? 'text-red-700' : 'text-[#0d8f84] font-semibold'}`} role="status">{note?.text || ''}</p>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a photo" onChange={choose} />
    </div>
  );
}

/** The signed-in person's avatar as a button that opens the photo window (top bar and phone menu). */
export function MyPhotoButton({ className = '', title, children }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const id = user?._id || user?.id;
  return (
    <>
      <button type="button" className={`my-photo ${className}`.trim()} title={title} aria-label="Your profile photo" onClick={() => setOpen(true)}>{children}</button>
      {open && (
        <Modal title="Your photo" subtitle="Shown next to your name in Feham." onClose={() => setOpen(false)}>
          <PhotoEditor id={id} name={user?.name} own />
        </Modal>
      )}
    </>
  );
}
