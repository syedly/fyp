// Workspace files attached to chat email drafts. An attachment is any Workspace item with a file (an
// uploaded or AI-made file, or a diagram image) that the user may open: their own or one shared with them.
// Drafts keep short references; each file's location is looked up again, with access checked, when sending.
const mongoose = require('mongoose');
const Artifact = require('../models/Artifact');
const { readableBy } = require('./artifactAccess');

const MAX_ATTACHMENTS = 5;
// Composio's Gmail tool takes at most 20 MiB of attachments in total.
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// Distinct Workspace item ids from [id] or [{ id }], or null when the list is not valid.
function attachmentIds(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const ids = [];
  for (const item of value) {
    const id = String(item && typeof item === 'object' ? item.id : item ?? '').trim().toLowerCase();
    if (!/^[a-f0-9]{24}$/.test(id)) return null;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.length > MAX_ATTACHMENTS ? null : ids;
}

function fileDetails(artifact) {
  const extension = String(artifact.originalFilename || artifact.fileUrl || '').split('?')[0].split('.').pop().toLowerCase();
  const stem = String(artifact.title || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim()
    .replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'attachment';
  return {
    filename: artifact.originalFilename || `${stem}.${extension}`,
    mimeType: artifact.mimeType || IMAGE_TYPES[extension] || 'application/octet-stream',
  };
}

// The items among ids that the user may open and that have a file, in the order given, each with its
// fileUrl (for sending only; chats keep attachmentRef()).
async function resolveAttachments(userId, ids) {
  if (!ids?.length) return [];
  const found = await Artifact.find({ ...readableBy(userId), _id: mongoose.trusted({ $in: ids }) })
    .select('title type fileUrl mimeType fileSize originalFilename')
    .lean();
  const byId = new Map(found.filter((item) => item.fileUrl).map((item) => [String(item._id), item]));
  return ids.filter((id) => byId.has(id)).map((id) => {
    const artifact = byId.get(id);
    return { id, title: artifact.title, ...fileDetails(artifact), size: artifact.fileSize || 0, fileUrl: artifact.fileUrl };
  });
}

function attachmentRef({ id, title, filename, mimeType, size }) {
  return { id, title, filename, mimeType, size };
}

// A clean draft (emailDrafts.emailDraft) as a chat message keeps it: unsent, with its attachments resolved.
// Attachments the user may not open are left out.
async function draftForChat(userId, draft) {
  const { attachmentIds: ids, ...fields } = draft;
  const attachments = await resolveAttachments(userId, ids);
  return { ...fields, attachments: attachments.map(attachmentRef), status: 'draft' };
}

module.exports = {
  MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, attachmentIds, attachmentRef, draftForChat, resolveAttachments,
};
