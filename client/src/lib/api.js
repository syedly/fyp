const API_URL = import.meta.env.VITE_API_URL;

let _accessToken = null;
let _onUnauthorized = null;

export function setAccessToken(token) { _accessToken = token; }
export function getAccessToken() { return _accessToken; }
export function setUnauthorizedHandler(fn) { _onUnauthorized = fn; }

// Each refresh rotates the refresh token, so parallel refreshes would race (and could log the user out).
// Concurrent callers share one request.
let _refreshing = null;
export function silentRefresh() {
  _refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!res.ok || res.status === 204) return null; // 204: no session cookie (not logged in)
      const { accessToken } = await res.json();
      _accessToken = accessToken;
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
      _onUnauthorized?.();
      return res;
    }
    headers['Authorization'] = `Bearer ${newToken}`;
    return fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include' });
  }
  return res;
}

export async function apiJSON(path, options = {}) {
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
  RATE_LIMITED: "You're sending messages too quickly. Please wait a minute and try again.",
  PURCHASE_REQUIRED: 'This course is sold in the marketplace. Buy access to join it.',
  NOT_PURCHASED: 'Buy this product to download it.',
  PAYMENTS_NOT_CONFIGURED: 'Payments are not set up yet. Please try again later.',
  LOCATION_REQUIRED: 'This class checks your location. Allow location access and try again.',
  MISSING_PERMISSION: "Your account doesn't have permission for this. Ask the Super Admin if you need it.",
  SUPER_ADMIN_ONLY: 'Only the Super Admin can do this.',
  ACCOUNT_INACTIVE: 'This account is deactivated. Please contact the administration.',
  PASSWORD_CHANGE_REQUIRED: 'Please choose a new password first.',
  REGISTRATION_CLOSED: 'Accounts are created by the university. Please contact the Admission office.',
};

// Starts a purchase: our server returns a Stripe Checkout URL (or the demo checkout page in development).
export async function startCheckout(productId) {
  const { checkoutUrl } = await apiJSON('/payments/checkout-session', {
    method: 'POST',
    body: JSON.stringify({ productId }),
  });
  window.location.href = checkoutUrl;
}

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

export function formatPrice(cents, currency = 'usd') {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: (currency || 'usd').toUpperCase() }).format((cents || 0) / 100);
}

// Turns an error from apiJSON into a message for the user: our error codes first, then the server's message.
export function friendlyError(err) {
  return FRIENDLY_MESSAGES[err?.code] || err?.message || 'Something went wrong. Please try again.';
}
