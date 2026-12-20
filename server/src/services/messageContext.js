// The text a saved chat message contributes to model context (history, schedules, compaction).
// Images and Workspace items are short text references; file bytes and artifact content never appear.

const { ARTIFACT_TYPES } = require('../models/Artifact');

// The AI engine rejects a history or compaction turn longer than this.
const MAX_CONTEXT_MESSAGE_CHARS = 30000;

function artifactReference({ title, version, type }) {
  return `[Artifact: ${title} (v${version}, ${type})]`;
}

function pinnedReference({ title, version, type }) {
  return `[Pinned: ${title} (v${version}, ${type})]`;
}

// The whole draft, so the assistant can revise it ("make it shorter") or refer to what was sent.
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

// The pointer a chat message keeps to a Workspace item, or null when the value is not a valid one.
function artifactRef(value) {
  if (!value || typeof value !== 'object' || !/^[a-f0-9]{24}$/.test(String(value.id))) return null;
  const version = Number(value.version);
  const title = String(value.title || '').trim().slice(0, 160);
  if (!title || !Number.isInteger(version) || version < 1 || !ARTIFACT_TYPES.includes(value.type)) return null;
  return {
    id: String(value.id),
    title,
    type: value.type,
    version,
    action: value.action === 'updated' ? 'updated' : 'created',
  };
}

function messageContextText(message) {
  const references = [];
  if (message.imageUrl) {
    references.push(`[Image: ${message.imageCaption || 'Educational visual'} at ${message.imageUrl}]`);
  }
  for (const artifact of message.artifacts || []) references.push(artifactReference(artifact));
  for (const pinned of message.pinnedArtifacts || []) references.push(pinnedReference(pinned));
  if (message.emailDraft?.body) references.push(emailDraftReference(message.emailDraft));
  for (const run of message.subagents || []) references.push(`[Sub-Agent: ${run.title} (${run.status})]`);
  const text = String(message.text || '');
  if (!references.length) return text;

  // A message may already be at the limit, so shorten its text to keep the references.
  const suffix = `\n${references.join('\n')}`.slice(0, MAX_CONTEXT_MESSAGE_CHARS - 1);
  const room = MAX_CONTEXT_MESSAGE_CHARS - suffix.length;
  return (text.length > room ? `${text.slice(0, Math.max(0, room - 1))}…` : text) + suffix;
}

module.exports = {
  MAX_CONTEXT_MESSAGE_CHARS,
  artifactRef,
  artifactReference,
  emailDraftReference,
  messageContextText,
  pinnedReference,
};
