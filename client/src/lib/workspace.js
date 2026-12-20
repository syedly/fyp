// Workspace (saved notes, quizzes, diagrams, uploads): API calls and display helpers shared by the
// Workspace page, the chat's Workspace drawer, and "@" pins in the chat composer.
import { apiJSON } from './api';

export const MAX_PINNED = 5;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const UPLOAD_ACCEPT = '.pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown,.csv,.json';
// The AI engine rejects a history turn longer than this (same limit as server/src/services/messageContext.js).
const MAX_CONTEXT_MESSAGE_CHARS = 30000;

export const WORKSPACE_TABS = [
  { id: 'all', label: 'All', filter: {} },
  { id: 'ai', label: 'AI Artifacts', filter: { source: 'ai,schedule' } },
  { id: 'files', label: 'My Files', filter: { source: 'upload' } },
  { id: 'diagrams', label: 'Diagrams', filter: { type: 'diagram' } },
  { id: 'notes', label: 'Notes', filter: { type: 'note,summary' } },
  { id: 'quizzes', label: 'Quizzes', filter: { type: 'quiz' } },
  { id: 'shared', label: 'Shared with me', filter: { scope: 'shared' } },
];

export const ACCESS_LABELS = { view: 'View only', edit: 'Can edit' };

export const TYPE_LABELS = {
  note: 'Note', quiz: 'Quiz', diagram: 'Diagram', summary: 'Summary', code: 'Code', file: 'File',
};
export const SAVE_TYPES = ['note', 'summary', 'quiz', 'code', 'diagram'];
export const SOURCE_LABELS = { ai: 'AI', upload: 'Uploaded', schedule: 'Schedule' };
export const TYPE_STYLES = {
  note: 'bg-sky-100 text-sky-800',
  summary: 'bg-teal-100 text-teal-800',
  quiz: 'bg-violet-100 text-violet-800',
  diagram: 'bg-amber-100 text-amber-800',
  code: 'bg-slate-200 text-slate-800',
  file: 'bg-rose-100 text-rose-800',
};

function query(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') search.set(key, String(value).trim());
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

// scope: "own" (default), "shared" (shared with the user), or "all".
export async function listArtifacts({ q, type, source, threadId, ids, scope, signal } = {}) {
  const result = await apiJSON(`/artifacts${query({ q, type, source, threadId, scope, ids: ids?.join(',') })}`, { signal });
  return result.artifacts || [];
}

export async function getArtifact(id) {
  return (await apiJSON(`/artifacts/${encodeURIComponent(id)}`)).artifact;
}

export function createArtifact(fields) {
  return apiJSON('/artifacts', { method: 'POST', body: JSON.stringify(fields) });
}

export async function updateArtifact(id, changes) {
  const result = await apiJSON(`/artifacts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
  return result.artifact;
}

export function shareArtifact(id, email, permission = 'view') {
  return apiJSON(`/artifacts/${encodeURIComponent(id)}/share`, {
    method: 'POST',
    body: JSON.stringify({ email, permission }),
  });
}

export function unshareArtifact(id, userId) {
  return apiJSON(`/artifacts/${encodeURIComponent(id)}/share/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

export function deleteArtifact(id) {
  return apiJSON(`/artifacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function uploadArtifact(file) {
  const form = new FormData();
  form.append('file', file);
  return (await apiJSON('/artifacts/upload', { method: 'POST', body: form })).artifact;
}

// Fetches a text item's file so it downloads with its own name (a plain link would open it instead).
export async function downloadText(artifact) {
  const extension = artifact.type === 'code' ? 'txt' : 'md';
  const name = `${(artifact.title || 'workspace-item').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${extension}`;
  const url = URL.createObjectURL(new Blob([artifact.content || ''], { type: 'text/plain;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// The short pointer chats keep to a Workspace item.
export function artifactRef(artifact) {
  return {
    id: String(artifact.id || artifact._id),
    title: artifact.title,
    type: artifact.type,
    version: artifact.version,
  };
}

export function isImageArtifact(artifact) {
  return artifact?.type === 'diagram' || String(artifact?.mimeType || '').startsWith('image/');
}

export function workspacePath(id) {
  return `/workspace?artifact=${encodeURIComponent(id)}`;
}

// A starting title for "Save to Workspace": the reply's first heading or sentence.
export function suggestedTitle(text, fallback = 'Saved from chat') {
  const heading = /^#{1,6}\s+(.+)$/m.exec(text || '')?.[1];
  const firstLine = (text || '').split('\n').find((line) => line.trim()) || '';
  const title = (heading || firstLine)
    .replace(/[*_`#>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?:])\s/)[0];
  return (title.length > 80 ? `${title.slice(0, 79)}…` : title) || fallback;
}

// A starting type for "Save to Workspace", from what the reply looks like.
export function suggestedType(message) {
  const text = message.content || '';
  if (message.imageUrl) return 'diagram';
  if ((text.match(/^\s*\d+[.)]\s+.+\?\s*$/gm) || []).length >= 2) return 'quiz';
  if (/^```/m.test(text) && (text.match(/```/g) || []).length >= 2 && text.length < 4000) return 'code';
  if (/\b(?:summary|in short|key points|tl;dr)\b/i.test(text.slice(0, 300))) return 'summary';
  return 'note';
}

function emailDraftReference({
  to = [], cc = [], bcc = [], subject = '', body = '', status = 'draft', attachments = [],
}) {
  const recipients = [`to: ${to.join(', ')}`];
  if (cc.length) recipients.push(`cc: ${cc.join(', ')}`);
  if (bcc.length) recipients.push(`bcc: ${bcc.join(', ')}`);
  if (attachments.length) {
    recipients.push(`attachments: ${attachments.map(({ filename, id }) => `${filename} (id ${id})`).join(', ')}`);
  }
  return `[Email draft (${status}) ${recipients.join('; ')}; subject: "${subject}"]\n${body}\n[End of email draft]`;
}

// A chat message as model context, mirroring server/src/services/messageContext.js.
export function messageContextText(message) {
  const references = [];
  if (message.imageUrl) {
    references.push(`[Image: ${message.imageCaption || 'Educational visual'} at ${message.imageUrl}]`);
  }
  for (const item of message.artifacts || []) references.push(`[Artifact: ${item.title} (v${item.version}, ${item.type})]`);
  for (const item of message.pinnedArtifacts || []) references.push(`[Pinned: ${item.title} (v${item.version}, ${item.type})]`);
  if (message.emailDraft?.body) references.push(emailDraftReference(message.emailDraft));
  for (const run of message.subagents || []) references.push(`[Sub-Agent: ${run.title} (${run.status})]`);
  const text = String(message.content || '');
  if (!references.length) return text;
  const suffix = `\n${references.join('\n')}`.slice(0, MAX_CONTEXT_MESSAGE_CHARS - 1);
  const room = MAX_CONTEXT_MESSAGE_CHARS - suffix.length;
  return (text.length > room ? `${text.slice(0, Math.max(0, room - 1))}…` : text) + suffix;
}

// The Workspace item an AI reply created or updated (its "artifact" stream event), or null if malformed.
export function artifactEventRef(value) {
  if (!value || !/^[a-f0-9]{24}$/.test(String(value.id))) return null;
  const version = Number(value.version);
  const title = String(value.title || '').trim().slice(0, 160);
  if (!title || !Number.isInteger(version) || version < 1 || !TYPE_LABELS[value.type]) return null;
  return {
    id: String(value.id), title, type: value.type, version, action: value.action === 'updated' ? 'updated' : 'created',
  };
}

// The "@word" being typed just before the caret, as { start, end, query }, or null.
export function mentionAt(text, caret) {
  const before = String(text || '').slice(0, caret);
  const match = /(^|\s)@([^\s@]{0,40})$/.exec(before);
  return match ? { start: caret - match[2].length - 1, end: caret, query: match[2] } : null;
}

// Adds or refreshes one item reference in a list (most recent last, at most five).
export function withRef(refs, ref) {
  return [...(refs || []).filter((item) => item.id !== ref.id), ref].slice(-MAX_PINNED);
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

export function timeAgo(value) {
  if (!value) return '';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  const [unit, size] = units.find(([, length]) => seconds >= length) || ['minute', 60];
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-Math.round(seconds / size), unit);
}
