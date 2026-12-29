// AI Site Studio and student blog API calls. The server enforces every rule (owner only, admin permission, limits).
import { apiFetch, apiJSON } from './api';

const post = (path, body) => apiJSON(path, { method: 'POST', body: JSON.stringify(body || {}) });

export const getStudio = () => apiJSON('/site-studio');
export const updateSlug = (slug) => post('/site-studio/slug', { slug });
export const syncLms = () => post('/site-studio/sync-lms');
export const restoreVersion = (versionId) => post('/site-studio/restore', { versionId });
export const submitSite = () => post('/site-studio/submit');
export const listSiteMessages = () => apiJSON('/site-studio/messages');
export const deleteSiteMessage = (id) => apiJSON(`/site-studio/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });

/**
 * One AI edit, with live progress: onEvent gets { stage, message } while the server works. Resolves with
 * { edit, state } when the new version is saved; rejects with the server's error (nothing changed).
 */
export async function aiEditStream(prompt, onEvent) {
  const response = await apiFetch('/site-studio/ai-edit?stream=1', { method: 'POST', body: JSON.stringify({ prompt }) });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.error || `The AI edit failed (${response.status}).`);
    error.code = body.code;
    throw error;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      const line = frame.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      let event;
      try { event = JSON.parse(line.slice(5).trim()); } catch { continue; }
      if (event.error) {
        const error = new Error(event.error);
        error.code = event.code;
        throw error;
      }
      if (event.done) result = { edit: event.edit, state: event.state };
      else onEvent?.(event);
    }
  }
  if (!result) throw new Error('The AI edit stopped before it finished. Nothing was changed.');
  return result;
}

// Admin moderation queue.
export function listStudentSites({ status = '', q = '' } = {}) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q.trim()) params.set('q', q.trim());
  return apiJSON(`/admin/student-sites${params.toString() ? `?${params}` : ''}`);
}
export const getStudentSite = (siteId) => apiJSON(`/admin/student-sites/${encodeURIComponent(siteId)}`);
export const decideStudentSite = (siteId, { action, note = '', versionId }) =>
  post(`/admin/student-sites/${encodeURIComponent(siteId)}/decision`, { action, note, ...(versionId ? { versionId } : {}) });

// Student blog.
export const listMyPosts = () => apiJSON('/blog/mine');
export const createPost = (data) => post('/blog', data);
export const updatePost = (id, data) => apiJSON(`/blog/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deletePost = (id) => apiJSON(`/blog/${encodeURIComponent(id)}`, { method: 'DELETE' });

/**
 * Live sites are served by the API server at /org/<slug>, on the server's own origin (away from the app's sign-in).
 * VITE_SITES_ORIGIN names that server when the app reaches its API through its own domain (VITE_API_URL=/api on
 * Vercel), or VITE_SERVER_URL on the Railway setup; otherwise it is the origin of VITE_API_URL.
 */
function sitesOrigin() {
  const explicit = import.meta.env.VITE_SITES_ORIGIN || import.meta.env.VITE_SERVER_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  return new URL(import.meta.env.VITE_API_URL, window.location.origin).origin;
}

export function liveSiteUrl(livePath) {
  try {
    return new URL(livePath, sitesOrigin()).toString();
  } catch {
    return livePath;
  }
}

/**
 * The public address of a site page: the subdomain form when the university set STUDENT_SITES_BASE_DOMAIN,
 * otherwise <API server>/org/<slug>/ (page: '' for the home page, or a page slug).
 */
export function siteUrl(site, config, page = '') {
  if (!site) return '';
  const base = config?.subdomainUrl ? `${config.subdomainUrl.replace(/\/+$/, '')}/` : liveSiteUrl(site.livePath);
  return page ? `${base}${encodeURIComponent(page)}` : base;
}

/** True for an address that only works on this computer (localhost, 127.0.0.1, ::1, *.localhost). */
export function isLocalUrl(url) {
  try {
    const { hostname } = new URL(url);
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname) || hostname.endsWith('.localhost');
  } catch {
    return true;
  }
}

export const STATUS_LABELS = {
  draft: 'Draft',
  pending_approval: 'Pending Approval',
  published: 'Live',
  rejected: 'Not approved',
  suspended: 'Suspended',
};

/** The badge text for a site: "Changes Requested" when the admin sent it back with a note. */
export function statusLabel(site) {
  if (!site) return '';
  if (site.status === 'rejected' && site.lastDecision === 'request_changes') return 'Changes Requested';
  return STATUS_LABELS[site.status] || site.status;
}

export const STATUS_TONE = {
  draft: 'bg-slate-100 text-slate-700 ring-slate-300',
  pending_approval: 'bg-amber-100 text-amber-800 ring-amber-300',
  published: 'bg-emerald-100 text-emerald-800 ring-emerald-300',
  rejected: 'bg-rose-100 text-rose-800 ring-rose-300',
  suspended: 'bg-red-100 text-red-800 ring-red-300',
};
