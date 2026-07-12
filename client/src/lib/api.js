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
  const headers = { 'Content-Type': 'application/json', ...options.headers };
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
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
