const API_URL = import.meta.env.VITE_API_URL;
const AI_ENGINE_URL = import.meta.env.VITE_AI_ENGINE_URL;

// The server's own address, for files and student websites it serves itself. Set VITE_SERVER_URL when VITE_API_URL is a
// path on the client's domain ("/api", passed on to the server by the host); otherwise it is the API's origin.
const SERVER_ORIGIN = (import.meta.env.VITE_SERVER_URL || API_URL.replace(/\/api\/?$/, '')).replace(/\/$/, '');

export function publicMediaUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${SERVER_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
}

let _accessToken = null;
let _onUnauthorized = null;

// Why the last session ended, when the server said so (e.g. a newer login on another device). Shown on the login page.
let _sessionNotice = '';
export function getSessionNotice() { return _sessionNotice; }

export function setAccessToken(token) {
  _accessToken = token;
  if (token) _sessionNotice = '';
}
export function getAccessToken() { return _accessToken; }
export function setUnauthorizedHandler(fn) { _onUnauthorized = fn; }

// Each refresh rotates the refresh token, so parallel refreshes would race (and could log the user out).
// Concurrent callers share one request.
let _refreshing = null;
// The last refresh got no answer (no network, or the server had a fault): that is not a logout.
let _refreshFailed = false;
const RETRY_AFTER = [800, 2500];

async function requestRefresh() {
  for (let i = 0; ; i += 1) {
    const res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' }).catch(() => null);
    _refreshFailed = !res || res.status >= 500;
    if (!_refreshFailed || i >= RETRY_AFTER.length) return res;
    await new Promise((r) => setTimeout(r, RETRY_AFTER[i]));
  }
}

export function silentRefresh() {
  _refreshing ??= (async () => {
    try {
      const res = await requestRefresh();
      if (!res || res.status === 204) return null; // no session cookie (not logged in)
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (['SESSION_REPLACED', 'ACCOUNT_INACTIVE'].includes(data.code)) _sessionNotice = data.error || '';
        return null;
      }
      const { accessToken } = await res.json();
      setAccessToken(accessToken);
      return accessToken;
    } catch {
      return null;
    } finally {
      _refreshing = null;
    }
  })();
  return _refreshing;
}

export async function apiFetch(path, options = {}) {
  // FormData uploads need the browser to set Content-Type itself (with the multipart boundary).
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...options.headers };
  if (_accessToken) headers['Authorization'] = `Bearer ${_accessToken}`;

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401) {
    const newToken = await silentRefresh();
    if (!newToken) {
      if (!_refreshFailed) _onUnauthorized?.();
      return res;
    }
    headers['Authorization'] = `Bearer ${newToken}`;
    return fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include' });
  }
  return res;
}

// Identical GET requests that are already on their way share one response (React StrictMode runs every effect twice in
// development, and the layout and page often ask for the same data at once). Each caller gets its own copy.
// Only concurrent requests are shared, nothing is cached afterwards, so data is never stale.
const inflight = new Map();
const copyOf = (data) => (typeof structuredClone === 'function' ? structuredClone(data) : JSON.parse(JSON.stringify(data)));

export async function apiJSON(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (method !== 'GET' || options.body || options.signal) return requestJSON(path, options);
  const key = `${_accessToken || ''} ${path}`;
  let pending = inflight.get(key);
  if (!pending) {
    pending = requestJSON(path, options);
    inflight.set(key, pending);
    const forget = () => { if (inflight.get(key) === pending) inflight.delete(key); };
    pending.then(forget, forget);
  }
  return copyOf(await pending);
}

async function requestJSON(path, options = {}) {
  let res;
  try {
    res = await apiFetch(path, options);
  } catch (e) {
    const err = new Error(
      e?.message === 'Failed to fetch'
        ? 'Could not reach the Feham server. Make sure the API is running, then try again.'
        : (e?.message || 'Network error'),
    );
    err.code = 'NETWORK_ERROR';
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (HTTP ${res.status})`);
    err.code = data.code;
    err.status = res.status;
    err.data = data; // e.g. clash lists on 409 TIMETABLE_CLASH / MAKEUP_CONFLICTS
    // An admin reset this password while the user was logged in: AuthContext reloads the user and redirects.
    if (data.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event('feham:password-change-required'));
    throw err;
  }
  return data;
}

export async function aiJSON(path, options = {}) {
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...options.headers };
  if (_accessToken) headers.Authorization = `Bearer ${_accessToken}`;
  let res = await fetch(`${AI_ENGINE_URL}${path}`, { ...options, headers });
  if (res.status === 401) {
    const token = await silentRefresh();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      res = await fetch(`${AI_ENGINE_URL}${path}`, { ...options, headers });
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail && typeof data.detail === 'object' ? data.detail : {};
    const err = new Error(detail.error || data.detail || `Request failed (HTTP ${res.status})`);
    err.code = detail.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

const FRIENDLY_MESSAGES = {
  AI_BUSY: 'The AI is busy right now. Please try again in a minute.',
  AI_ENGINE_DOWN: 'The AI service is offline.',
  AI_TIMEOUT: 'The AI took too long to answer. Please try again, or ask for fewer questions.',
  AI_BAD_INPUT: 'The AI could not use that input. Please check it and try again.',
  AI_CONFIG_ERROR: 'The AI service is not set up correctly. Please tell your teacher or the admin.',
  AI_KEY_REQUIRED: 'Add your provider API key in AI chat settings before using AI features.',
  AI_MODEL_REQUIRED: 'Enter the model ID required by your provider in AI chat settings.',
  AI_BASE_URL_REQUIRED: 'Add your custom provider base URL in AI chat settings.',
  AI_PROVIDER_AUTH_FAILED: 'Your provider rejected the saved API key. Check it in AI chat settings.',
  AI_PROVIDER_RATE_LIMITED: 'Your provider rate limit was reached. Please wait and try again.',
  AI_PROVIDER_UNAVAILABLE: 'Your AI provider is temporarily unavailable. Please try again.',
  AI_PROVIDER_TIMEOUT: 'Your AI provider took too long to respond. Please try again.',
  AI_PROVIDER_BAD_REQUEST: 'Your provider could not use that model or request. Check the model ID and try again.',
  AI_BAD_OUTPUT: 'The AI returned an incomplete quiz. Please try again.',
  NO_TRANSCRIPT: 'This video has no captions we can use.',
  INVALID_YOUTUBE_URL: "That doesn't look like a YouTube video link.",
  YOUTUBE_BLOCKED: 'YouTube is blocking caption requests right now. Please try again later.',
  INVALID_URL: 'Please enter a web address starting with http:// or https://.',
  URL_FETCH_FAILED: "We couldn't open that web page. Check the link and try again.",
  NO_TEXT: "We couldn't read any text from that source.",
  INVALID_PDF: "We couldn't read that PDF. Try another file.",
  RATE_LIMITED: "You're sending messages too quickly. Please wait a minute and try again.",
  ENROLLMENT_REQUIRED: 'This course belongs to a class section. The university enrolls you through your section.',
  COMPOSIO_NOT_CONFIGURED: 'Add COMPOSIO_API_KEY to ai-engine/.env, then restart the AI service.',
  COMPOSIO_AUTH_FAILED: 'Composio rejected its API key. Check COMPOSIO_API_KEY in ai-engine/.env.',
  COMPOSIO_UNAVAILABLE: 'Composio is temporarily unavailable. Please try again.',
  INTEGRATION_ALREADY_CONNECTED: 'This account is already connected.',
  OPENROUTER_KEY_REQUIRED: 'Add your OpenRouter API key in chat settings before using OpenRouter.',
  OPENROUTER_AUTH_FAILED: 'OpenRouter rejected this API key. Check it in chat settings.',
  OPENROUTER_UNAVAILABLE: 'OpenRouter is temporarily unavailable. Please try again.',
  OPENROUTER_TIMEOUT: 'OpenRouter took too long to respond. Please try again.',
  OPENROUTER_BAD_REQUEST: 'OpenRouter could not use that model or request. Check the selected model and try again.',
  KEY_ENCRYPTION_NOT_CONFIGURED: 'The API server needs its AI provider encryption key configured.',
  AI_MODEL_NOT_AVAILABLE: 'That Gemini model is not enabled on this AI engine.',
  MEMORY_NOT_CONFIGURED: 'Memory storage is not configured. Check the AI engine MongoDB settings.',
  MEMORY_UNAVAILABLE: 'Saved memories are temporarily unavailable. Please try again.',
  MEMORY_NOT_FOUND: 'That saved memory was not found.',
  KNOWLEDGE_NOT_CONFIGURED: 'The private knowledge base is not configured. Check the AI engine MongoDB settings.',
  KNOWLEDGE_DOCUMENT_LIMIT: 'Your knowledge base has reached its 100-file limit.',
  KNOWLEDGE_SIZE_LIMIT: 'Your knowledge base has reached its storage limit.',
  KNOWLEDGE_FILE_TOO_LARGE: 'PDF files or extracted text exceed the knowledge base size limit.',
  KNOWLEDGE_EMBEDDING_FAILED: 'The PDF could not be indexed. Please try again.',
  KNOWLEDGE_STORAGE_FAILED: 'The PDF could not be saved to your knowledge base.',
  KNOWLEDGE_UNAVAILABLE: 'Your private knowledge base is temporarily unavailable.',
  KNOWLEDGE_FILE_NOT_FOUND: 'That PDF was not found in your knowledge base.',
  UNSUPPORTED_KNOWLEDGE_FILE: 'Upload a PDF file.',
  NO_ATTACHMENT_TEXT: 'No selectable text was found in that PDF. Scanned PDFs need OCR before they can be used.',
  ATTACHMENT_TOO_LARGE: 'Each chat attachment must be 10 MB or smaller.',
  ATTACHMENTS_TOO_LARGE: 'All chat attachments together must be 20 MB or smaller.',
  QUIZ_ATTACHMENT_BLOCKED: 'Attachments are disabled while a quiz is active.',
  LOCATION_REQUIRED: 'This class checks your location. Allow location access and try again.',
  MISSING_PERMISSION: "Your account doesn't have permission for this. Ask the Super Admin if you need it.",
  SUPER_ADMIN_ONLY: 'Only the Super Admin can do this.',
  ACCOUNT_INACTIVE: 'This account is deactivated. Please contact the administration.',
  PASSWORD_CHANGE_REQUIRED: 'Please choose a new password first.',
  REGISTRATION_CLOSED: 'Accounts are created by the university. Please contact the Admission office.',
};

// Downloads a protected file (needs the Authorization header, so a plain link won't do).
export async function apiDownload(path, fallbackName = 'download') {
  const res = await apiFetch(path);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.error || `Download failed (HTTP ${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  const disposition = res.headers.get('Content-Disposition') || '';
  const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Turns an error from apiJSON into a message for the user: our error codes first, then the server's message.
export function friendlyError(err) {
  return FRIENDLY_MESSAGES[err?.code] || err?.message || 'Something went wrong. Please try again.';
}
