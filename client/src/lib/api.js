const API_URL = import.meta.env.VITE_API_URL;

let _accessToken = null;
let _onUnauthorized = null;

export function setAccessToken(token) { _accessToken = token; }
export function getAccessToken() { return _accessToken; }
export function setUnauthorizedHandler(fn) { _onUnauthorized = fn; }

async function silentRefresh() {
  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) return null;
  const { accessToken } = await res.json();
  _accessToken = accessToken;
  return accessToken;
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
      _onUnauthorized?.();
      return res;
    }
    headers['Authorization'] = `Bearer ${newToken}`;
    return fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include' });
  }
  return res;
}

export async function apiJSON(path, options = {}) {
  const res = await apiFetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (HTTP ${res.status})`);
    err.code = data.code;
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
  AI_BAD_OUTPUT: 'The AI returned an incomplete quiz. Please try again.',
  NO_TRANSCRIPT: 'This video has no captions we can use.',
  INVALID_YOUTUBE_URL: "That doesn't look like a YouTube video link.",
  YOUTUBE_BLOCKED: 'YouTube is blocking caption requests right now. Please try again later.',
  INVALID_URL: 'Please enter a web address starting with http:// or https://.',
  URL_FETCH_FAILED: "We couldn't open that web page. Check the link and try again.",
  NO_TEXT: "We couldn't read any text from that source.",
  INVALID_PDF: "We couldn't read that PDF. Try another file.",
};

// Turns an error from apiJSON into a message for the user: our error codes first, then the server's message.
export function friendlyError(err) {
  return FRIENDLY_MESSAGES[err?.code] || err?.message || 'Something went wrong. Please try again.';
}
