/**
 * A student's portal settings (server: /api/preferences). One shared copy, so a change on the Settings page shows at
 * once on the dashboard, in the sidebar and on every other screen.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiJSON } from './api';

const DEFAULTS = { mutedNotifications: [], hiddenWidgets: [], textSize: 'normal', contrast: 'normal', motion: 'normal', timetableView: 'sheet', courses: [] };
const EMPTY = { userId: null, preferences: DEFAULTS, account: null, options: null, loaded: false, error: '' };
let state = EMPTY;
const listeners = new Set();
const put = (patch) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => state;

export async function loadPreferences(userId) {
  if (state.userId !== userId) put({ ...EMPTY, userId });
  try {
    const d = await apiJSON('/preferences');
    if (state.userId === userId) put({ preferences: { ...DEFAULTS, ...d.preferences }, account: d.account, options: d.options, loaded: true, error: '' });
  } catch (e) {
    if (state.userId === userId) put({ error: e.message });
  }
}
/** Shows the change at once, saves it, and puts the old value back when the server refuses it. */
export async function savePreferences(patch) {
  const before = state.preferences;
  put({ preferences: { ...before, ...patch } });
  try {
    const d = await apiJSON('/preferences', { method: 'PATCH', body: JSON.stringify(patch) });
    put({ preferences: { ...DEFAULTS, ...d.preferences } });
  } catch (e) {
    put({ preferences: before });
    throw e;
  }
}
export async function saveCourse(offeringId, body) {
  const d = await apiJSON(`/preferences/courses/${offeringId}`, { method: 'PUT', body: JSON.stringify(body) });
  put({ preferences: { ...DEFAULTS, ...d.preferences } });
}
export async function saveContact(body) {
  const d = await apiJSON('/preferences/contact', { method: 'PATCH', body: JSON.stringify(body) });
  put({ account: d.account });
}

/** { preferences, account, options, loaded, error }. Only students have these settings; others get the defaults. */
export function usePreferences() {
  const { user } = useAuth();
  const s = useSyncExternalStore(subscribe, snapshot);
  const userId = user?.role === 'Student' && !user.mustChangePassword ? user._id : null;
  useEffect(() => { if (userId && state.userId !== userId) loadPreferences(userId); }, [userId]);
  return s.userId === userId ? s : EMPTY;
}

/** The student's own name and colour of a course: { name, color } (name = the official title when none is set). */
export function courseLook(preferences, offeringId, title = '') {
  const c = offeringId ? preferences.courses.find((x) => x.offeringId === offeringId) : null;
  return { name: c?.nickname || title, color: c?.color || '', renamed: !!c?.nickname };
}

/** Puts text size, contrast and motion on <html> while a student is signed in; removed on sign out. */
export function DisplayPreferences() {
  const { preferences: { textSize, contrast, motion } } = usePreferences();
  useEffect(() => {
    const { dataset } = document.documentElement;
    const values = { textSize, contrast, motion };
    Object.entries(values).forEach(([k, v]) => { if (v === 'normal') delete dataset[k]; else dataset[k] = v; });
    return () => Object.keys(values).forEach((k) => { delete dataset[k]; });
  }, [textSize, contrast, motion]);
  return null;
}
