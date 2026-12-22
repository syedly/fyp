/** AI features API (spec v2 Phase 13): settings, usage, chat token, teacher assistant drafts, My Reports. */
import { useEffect, useState } from 'react';
import { apiJSON, apiDownload } from './api';

const qs = (p = {}) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

export const me = () => apiJSON('/ai/me');
export const getPolicy = () => apiJSON('/ai/policy');
export const updatePolicy = (b) => apiJSON('/ai/policy', json('PUT', b));
export const usage = (p) => apiJSON(`/ai/usage${qs(p)}`);
export const usageCsv = (p, type = 'csv') => apiDownload(`/ai/usage/export${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : undefined })}`, `ai-usage.${type}`);

export const assistantOptions = () => apiJSON('/ai/assistant/options');
export const generateDraft = (b) => apiJSON('/ai/assistant', json('POST', b));
export const drafts = (p) => apiJSON(`/ai/drafts${qs(p)}`);
export const draft = (id) => apiJSON(`/ai/drafts/${id}`);
export const updateDraft = (id, b) => apiJSON(`/ai/drafts/${id}`, json('PATCH', b));
export const setDraftStatus = (id, status) => apiJSON(`/ai/drafts/${id}/status`, json('POST', { status }));
export const publishDraft = (id, b) => apiJSON(`/ai/drafts/${id}/publish`, json('POST', b));
export const draftPdf = (id, answers, name) => apiDownload(`/ai/drafts/${id}/pdf${answers ? '?answers=1' : ''}`, name);

export const myReport = () => apiJSON('/ai/my-report');
export const generateMyReport = () => apiJSON('/ai/my-report', { method: 'POST' });

// The chat token: fetched from the server (which checks the AI settings), reused until shortly before it expires.
let chat = null;
export async function chatToken(force = false) {
  if (!force && chat && chat.until > Date.now()) return chat.token;
  const r = await apiJSON('/ai/chat-token', { method: 'POST' });
  chat = { token: r.token, until: Date.now() + (r.expiresIn - 60) * 1000 };
  return chat.token;
}

// Which AI features the signed-in user has (one request per page load; refreshed with reloadAiFeatures()).
let featuresPromise = null;
const listeners = new Set();
export function reloadAiFeatures() {
  featuresPromise = me().catch(() => ({ features: [], publish: 'review' }));
  chat = null;
  featuresPromise.then((v) => listeners.forEach((fn) => fn(v)));
  return featuresPromise;
}
export function useAiFeatures() {
  const [v, setV] = useState(null);
  useEffect(() => {
    if (!featuresPromise) reloadAiFeatures();
    let alive = true;
    featuresPromise.then((r) => { if (alive) setV(r); });
    const fn = (r) => setV(r);
    listeners.add(fn);
    return () => { alive = false; listeners.delete(fn); };
  }, []);
  return v; // null while loading, then { features, publish }
}

export const KIND_LABEL = {
  mcq: 'MCQs', short: 'Short questions', long: 'Long questions', assignment: 'Assignment', outline: 'Lecture outline',
  'lesson-plan': 'Lesson plan', paper: 'Question paper', custom: 'Custom request',
};
export const FEATURE_LABEL = {
  quiz: 'AI quiz generator', assistant: 'AI teaching assistant', practice: 'AI practice quiz', reports: 'My Reports (AI analysis)', chat: 'Feham AI chat',
};
