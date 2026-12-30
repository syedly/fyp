/**
 * Profile photos. Every avatar asks for one person; requests made at the same moment go to the server as one, and the
 * answers are kept for the visit. A changed photo appears on every avatar of that person at once.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { apiJSON, publicMediaUrl } from './api';

const BATCH = 100; // the server's limit per request
const ID = /^[a-f0-9]{24}$/i;
const LONGEST_SIDE = 1200;

let viewer = null;
const known = new Map(); // id -> address, '' = no photo
const waiting = new Set();
const asked = new Set();
const listeners = new Set();
let timer = null;

const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

function keep(id, url) {
  known.set(String(id), url || '');
  emit();
}

async function send() {
  timer = null;
  const forViewer = viewer;
  const all = [...waiting];
  waiting.clear();
  for (let i = 0; i < all.length; i += BATCH) {
    const ids = all.slice(i, i + BATCH);
    ids.forEach((id) => asked.add(id));
    apiJSON(`/photos?ids=${ids.join(',')}`)
      .then(({ photos }) => {
        if (forViewer !== viewer) return;
        Object.entries(photos).forEach(([id, url]) => known.set(id, url));
        emit();
      })
      .catch(() => {}) // initials stay; the next page asks again
      .finally(() => ids.forEach((id) => asked.delete(id)));
  }
}

function want(id) {
  if (known.has(id) || asked.has(id) || waiting.has(id)) return;
  waiting.add(id);
  timer ??= setTimeout(send, 15);
}

/** The address of a person's photo ('' = none or not loaded yet). `viewerId`: the signed-in account. */
export function usePhoto(id, viewerId) {
  const key = ID.test(String(id || '')) ? String(id) : '';
  useEffect(() => {
    if (!key || !viewerId) return;
    // Another account signed in on this tab: it may see other photos.
    if (viewer !== viewerId) { viewer = viewerId; known.clear(); waiting.clear(); asked.clear(); }
    want(key);
  }, [key, viewerId]);
  return useSyncExternalStore(subscribe, () => known.get(key) || '');
}

/** A small square copy for lists (Cloudinary makes it); files kept on our own server are used as they are. */
export function smallPhoto(url, size = 160) {
  if (!url) return '';
  if (!url.startsWith('https://res.cloudinary.com/')) return url.startsWith('data:') || url.startsWith('blob:') ? url : publicMediaUrl(url);
  return url.replace('/upload/', `/upload/c_fill,w_${size},h_${size},q_auto,f_auto/`);
}

/** Makes a phone picture (often 5–10 MB) small enough to send, upright, and without its camera data. */
export async function preparePhoto(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('Choose a picture: JPEG, PNG or WebP.');
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('This picture could not be opened. Use a JPEG, PNG or WebP file.'); }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)),
  });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.88); });
  if (!blob) throw new Error('This picture could not be read. Try another one.');
  return blob;
}

/** The same picture as text, for forms that send it with their other fields. */
export async function photoDataUrl(file) {
  const blob = await preparePhoto(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('This picture could not be read. Try another one.'));
    reader.readAsDataURL(blob);
  });
}

/** `own`: the signed-in person's photo (everybody may change it); otherwise an office changes somebody else's. */
export async function uploadPhoto(id, file, { own = false } = {}) {
  const body = new FormData();
  body.append('photo', await preparePhoto(file), 'photo.jpg');
  const res = await apiJSON(`/photos/${own ? 'me' : id}`, { method: 'POST', body });
  keep(res.id, res.url);
  return res.url;
}

export async function removePhoto(id, { own = false } = {}) {
  const res = await apiJSON(`/photos/${own ? 'me' : id}`, { method: 'DELETE' });
  keep(res.id, '');
}
