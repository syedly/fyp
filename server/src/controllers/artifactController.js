const path = require('path');
const mongoose = require('mongoose');
const Artifact = require('../models/Artifact');
const ChatThread = require('../models/ChatThread');
const Schedule = require('../models/Schedule');
const User = require('../models/User');
const {
  accessOf, editableBy, forViewer, ownersOf, readableBy,
} = require('../services/artifactAccess');
const { workspaceFileType } = require('../services/fileSignatures');
const { isWorkspaceFileUrl, removeFile, storeFile } = require('../services/mediaStorage');

const { MAX_ARTIFACT_CONTENT_CHARS, MAX_SHARES } = Artifact;
const LIST_LIMIT = 100;
const UNSUPPORTED_FILE = 'Upload a PDF, Word, PowerPoint, Excel, PNG, JPEG, WebP, text, Markdown, CSV, or JSON file.';

function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// "quiz" or "quiz,note": the second form becomes a trusted $in, since app.js sanitizes filters.
function oneOrMany(value) {
  const values = String(value).split(',').map((item) => item.trim()).filter(Boolean);
  return values.length === 1 ? values[0] : mongoose.trusted({ $in: values });
}

function normalizeTags(tags = []) {
  return [...new Set(tags.map((tag) => String(tag).trim()).filter(Boolean))].slice(0, 10);
}

function cleanFilename(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/'));
  return base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255) || 'upload';
}

function titleFromFilename(filename) {
  return filename.replace(/\.[^.]+$/, '').trim().slice(0, 160) || 'Uploaded file';
}

// The chat message a "Save to Workspace" click came from (the user's own, and an assistant reply).
function savedMessageFilter(userId, threadId, messageIndex) {
  return { _id: threadId, userId, [`messages.${messageIndex}.role`]: 'assistant' };
}

// Records a save on its chat message, so the chat shows it and later context carries its reference.
// Matching only messages without this reference keeps a retried save from adding it twice.
async function linkToMessage(userId, threadId, messageIndex, artifact) {
  const id = String(artifact._id);
  await ChatThread.updateOne(
    {
      ...savedMessageFilter(userId, threadId, messageIndex),
      [`messages.${messageIndex}.artifacts.id`]: mongoose.trusted({ $ne: id }),
    },
    { $push: { [`messages.${messageIndex}.artifacts`]: {
      id, title: artifact.title, type: artifact.type, version: artifact.version, action: 'created',
    } } },
  );
}

// A Workspace file may only be linked by the user who uploaded it.
async function assertUsableFile(userId, fileUrl) {
  if (!isWorkspaceFileUrl(fileUrl)) return;
  const owned = await Artifact.exists({ userId, fileUrl, type: 'file' });
  if (!owned) throw httpError(404, 'That Workspace file was not found.', 'ARTIFACT_FILE_NOT_FOUND');
}

// Items saved from a schedule's thread (or by a scheduled run) are labelled as schedule items.
async function sourceFor(userId, threadId, scheduleId) {
  if (threadId && !(await ChatThread.exists({ _id: threadId, userId }))) {
    throw httpError(404, 'Chat thread not found');
  }
  if (scheduleId) {
    if (!(await Schedule.exists({ _id: scheduleId, userId }))) throw httpError(404, 'Schedule not found');
    return { source: 'schedule', scheduleId };
  }
  if (threadId) {
    const schedule = await Schedule.findOne({ userId, threadId }).select('_id').lean();
    if (schedule) return { source: 'schedule', scheduleId: schedule._id };
  }
  return { source: 'ai', scheduleId: null };
}

// "own" (default): the user's items; "shared": items others shared with them; "all": both.
const SCOPES = {
  own: (userId) => ({ userId }),
  shared: (userId) => ({ 'sharedWith.userId': userId }),
  all: readableBy,
};

async function listArtifacts(req, res, next) {
  try {
    const userId = req.user.sub;
    const conditions = [SCOPES[req.query.scope || 'own'](userId)];
    const filter = {};
    if (req.query.type) filter.type = oneOrMany(req.query.type);
    if (req.query.source) filter.source = oneOrMany(req.query.source);
    if (req.query.threadId) filter.threadId = req.query.threadId;
    // "ids" refreshes known items (pinned chat chips) in one request.
    if (req.query.ids) filter._id = oneOrMany(req.query.ids);
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (search) {
      const matches = () => mongoose.trusted({ $regex: escapeRegex(search), $options: 'i' });
      conditions.push({
        $or: [
          { title: matches() },
          { tags: matches() },
          { originalFilename: matches() },
          { content: matches() },
        ],
      });
    }
    const artifacts = await Artifact.find({ ...filter, $and: conditions })
      .select('-content')
      .sort({ updatedAt: -1 })
      .limit(LIST_LIMIT)
      .lean();
    const owners = await ownersOf(artifacts, userId);
    res.json({ artifacts: artifacts.map((artifact) => forViewer(artifact, userId, owners)) });
  } catch (error) { next(error); }
}

async function getArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const artifact = await Artifact.findOne({ _id: req.params.id, ...readableBy(userId) }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
    res.json({ artifact: forViewer(artifact, userId, await ownersOf([artifact], userId)) });
  } catch (error) { next(error); }
}

async function createArtifact(req, res, next) {
  const userId = req.user.sub;
  const {
    type, title, content = '', tags = [], fileUrl = '', threadId = null, scheduleId = null, messageIndex,
  } = req.body;
  const savedMessage = threadId && messageIndex !== undefined ? { threadId, messageIndex } : null;
  try {
    if (!content.trim() && !fileUrl) {
      return res.status(400).json({ error: 'Add content or a file before saving.', code: 'VALIDATION_ERROR' });
    }
    if (savedMessage) {
      const existing = await Artifact.findOne({ userId, ...savedMessage }).lean();
      if (existing) {
        await linkToMessage(userId, threadId, messageIndex, existing);
        return res.json({ artifact: existing, created: false });
      }
    }
    await assertUsableFile(userId, fileUrl);
    const link = await sourceFor(userId, threadId, scheduleId);
    if (savedMessage && !(await ChatThread.exists(savedMessageFilter(userId, threadId, messageIndex)))) {
      throw httpError(404, 'That chat message was not found.', 'CHAT_MESSAGE_NOT_FOUND');
    }
    const artifact = await Artifact.create({
      userId,
      threadId,
      ...link,
      ...(savedMessage ? { messageIndex } : {}),
      type,
      title,
      content,
      fileUrl,
      tags: normalizeTags(tags),
    });
    if (savedMessage) await linkToMessage(userId, threadId, messageIndex, artifact);
    res.status(201).json({ artifact: artifact.toObject(), created: true });
  } catch (error) {
    // Two quick saves of the same message: the unique index keeps one, so return that one.
    if (error.code === 11000 && savedMessage) {
      const existing = await Artifact.findOne({ userId, ...savedMessage }).lean().catch(() => null);
      if (existing) return res.json({ artifact: existing, created: false });
    }
    next(error);
  }
}

async function uploadArtifact(req, res, next) {
  let stored = null;
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.', code: 'VALIDATION_ERROR' });
    const originalFilename = cleanFilename(req.file.originalname);
    const fileType = workspaceFileType(req.file.buffer, originalFilename);
    if (!fileType) return res.status(400).json({ error: UNSUPPORTED_FILE, code: 'UNSUPPORTED_FILE' });
    const fromAssistant = req.body.source === 'ai';
    const threadId = fromAssistant ? req.body.threadId || null : null;
    const link = fromAssistant ? await sourceFor(req.user.sub, threadId, null) : { source: 'upload', scheduleId: null };

    // Cloudinary when configured (falling back to this server if it refuses the file), else local.
    stored = await storeFile('workspace', req.file.buffer, fileType);
    const artifact = await Artifact.create({
      userId: req.user.sub,
      source: link.source,
      type: 'file',
      threadId,
      scheduleId: link.scheduleId,
      title: req.body.title?.trim() || titleFromFilename(originalFilename),
      // Text files keep their text so search and chat can read them; a file the assistant made keeps the
      // Markdown it was made from; other files keep only metadata.
      // (Form fields arrive with CRLF line breaks.)
      content: ((fromAssistant && req.body.content?.replace(/\r\n/g, '\n')) || fileType.text || '')
        .slice(0, MAX_ARTIFACT_CONTENT_CHARS),
      fileUrl: stored.url,
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      resourceType: stored.resourceType,
      mimeType: fileType.mimeType,
      fileSize: req.file.size,
      originalFilename,
      tags: normalizeTags(String(req.body.tags || '').split(',')),
    });
    res.status(201).json({ artifact: artifact.toObject() });
  } catch (error) {
    if (stored) await removeFile({ ...stored, fileUrl: stored.url });
    next(error);
  }
}

// Changes the item in place and raises its version; it never creates a copy. The owner and users it is
// shared with to edit may change it.
async function updateArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const artifact = await Artifact.findOne({ _id: req.params.id, ...readableBy(userId) }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
    if (accessOf(artifact, userId) === 'view') {
      return res.status(403).json({ error: 'This item was shared with you to view only.', code: 'ARTIFACT_VIEW_ONLY' });
    }
    const {
      title, content, appendContent, tags, fileUrl, expectedVersion,
    } = req.body;
    if (expectedVersion !== undefined && expectedVersion !== artifact.version) {
      return res.status(409).json({
        error: `This item is now at v${artifact.version}. Reload it and try again.`,
        code: 'ARTIFACT_VERSION_CONFLICT',
      });
    }
    if (content !== undefined && appendContent !== undefined) {
      return res.status(400).json({ error: 'Send content or appendContent, not both.', code: 'VALIDATION_ERROR' });
    }
    if (artifact.type === 'file' && [content, appendContent, fileUrl].some((value) => value !== undefined)) {
      return res.status(400).json({
        error: 'Files are read-only. You can rename them or change their tags.',
        code: 'ARTIFACT_READ_ONLY',
      });
    }

    const changes = {};
    if (title !== undefined && title !== artifact.title) changes.title = title;
    if (content !== undefined && content !== artifact.content) changes.content = content;
    if (appendContent !== undefined) {
      changes.content = [artifact.content.trimEnd(), appendContent].filter(Boolean).join('\n\n');
    }
    if (tags !== undefined) {
      const normalized = normalizeTags(tags);
      if (normalized.join('\n') !== artifact.tags.join('\n')) changes.tags = normalized;
    }
    if (fileUrl !== undefined && fileUrl !== artifact.fileUrl) {
      await assertUsableFile(userId, fileUrl);
      changes.fileUrl = fileUrl;
    }
    const owners = await ownersOf([artifact], userId);
    if (!Object.keys(changes).length) return res.json({ artifact: forViewer(artifact, userId, owners), updated: false });
    if ((changes.content ?? artifact.content).length > MAX_ARTIFACT_CONTENT_CHARS) {
      return res.status(413).json({
        error: `This item would exceed ${MAX_ARTIFACT_CONTENT_CHARS.toLocaleString('en-US')} characters.`,
        code: 'ARTIFACT_TOO_LARGE',
      });
    }
    if (!(changes.content ?? artifact.content).trim() && !(changes.fileUrl ?? artifact.fileUrl)) {
      return res.status(400).json({ error: 'A Workspace item needs content or a file.', code: 'VALIDATION_ERROR' });
    }

    // Matching the version (and the right to edit, which the owner may have just revoked) keeps a
    // stale or unauthorized change from overwriting the item.
    const updated = await Artifact.findOneAndUpdate(
      { _id: artifact._id, version: artifact.version, ...editableBy(userId) },
      { $set: changes, $inc: { version: 1 } },
      { new: true, runValidators: true },
    ).lean();
    if (!updated) {
      return res.status(409).json({
        error: 'This item was changed by another update. Reload it and try again.',
        code: 'ARTIFACT_VERSION_CONFLICT',
      });
    }
    res.json({ artifact: forViewer(updated, userId, owners), updated: true });
  } catch (error) { next(error); }
}

async function deleteArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const artifact = await Artifact.findOneAndDelete({ _id: req.params.id, userId }).lean();
    if (!artifact) {
      if (await Artifact.exists({ _id: req.params.id, 'sharedWith.userId': userId })) {
        return res.status(403).json({ error: 'Only the owner can delete this item.', code: 'ARTIFACT_OWNER_ONLY' });
      }
      return res.status(404).json({ error: 'Workspace item not found' });
    }
    const id = String(artifact._id);
    // Chats (the owner's, and those of people it was shared with) stop pointing at or pinning it.
    await ChatThread.updateMany(
      {
        $or: [
          { 'messages.artifacts.id': id },
          { 'messages.pinnedArtifacts.id': id },
          { 'pinnedArtifacts.id': id },
        ],
      },
      { $pull: {
        'messages.$[].artifacts': { id },
        'messages.$[].pinnedArtifacts': { id },
        pinnedArtifacts: { id },
      } },
    );
    let removal = { removed: false };
    // Only files (uploaded or made by the assistant) own their file: a saved diagram points at a chat
    // image that the chat still shows.
    if (artifact.type === 'file' && artifact.fileUrl) {
      const stillLinked = await Artifact.exists({ userId, fileUrl: artifact.fileUrl });
      if (!stillLinked) removal = await removeFile(artifact);
    }
    res.json({
      success: true,
      fileRemoved: removal.removed,
      ...(removal.warning ? { warning: removal.warning } : {}),
    });
  } catch (error) { next(error); }
}

// POST /api/artifacts/:id/share { email, permission } — the owner shares the item with another
// EduPulse user, or changes the permission of someone it is already shared with.
async function shareArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const email = req.body.email.trim().toLowerCase();
    const permission = req.body.permission || 'view';
    const artifact = await Artifact.findOne({ _id: req.params.id, ...readableBy(userId) }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
    if (accessOf(artifact, userId) !== 'owner') {
      return res.status(403).json({ error: 'Only the owner can share this item.', code: 'ARTIFACT_OWNER_ONLY' });
    }
    const recipient = await User.findOne({ email }).select('name email').lean();
    if (!recipient) {
      return res.status(404).json({
        error: `No EduPulse account uses ${email}. Ask them to sign up, then share it again.`,
        code: 'SHARE_USER_NOT_FOUND',
      });
    }
    const recipientId = String(recipient._id);
    if (recipientId === String(userId)) {
      return res.status(400).json({ error: 'This item is already yours.', code: 'SHARE_WITH_SELF' });
    }
    const existing = (artifact.sharedWith || []).find((entry) => String(entry.userId) === recipientId);
    let updated = artifact;
    if (existing && existing.permission !== permission) {
      updated = await Artifact.findOneAndUpdate(
        { _id: artifact._id, userId, 'sharedWith.userId': recipientId },
        { $set: { 'sharedWith.$.permission': permission } },
        { new: true, timestamps: false },
      ).lean();
    } else if (!existing) {
      if ((artifact.sharedWith || []).length >= MAX_SHARES) {
        return res.status(400).json({ error: `An item can be shared with at most ${MAX_SHARES} people.`, code: 'SHARE_LIMIT' });
      }
      // Only adds the person if they are not already there, so two quick shares do not list them twice.
      updated = await Artifact.findOneAndUpdate(
        { _id: artifact._id, userId, 'sharedWith.userId': mongoose.trusted({ $ne: recipientId }) },
        { $push: { sharedWith: { userId: recipientId, email: recipient.email, permission, sharedAt: new Date() } } },
        { new: true, timestamps: false },
      ).lean() || await Artifact.findOne({ _id: artifact._id, userId }).lean();
    }
    if (!updated) return res.status(404).json({ error: 'Workspace item not found' });
    res.status(existing ? 200 : 201).json({
      artifact: forViewer(updated, userId),
      share: { userId: recipientId, email: recipient.email, name: recipient.name, permission },
      created: !existing,
    });
  } catch (error) { next(error); }
}

// DELETE /api/artifacts/:id/share/:userId — the owner stops sharing with someone; someone it was shared
// with may also remove themselves.
async function unshareArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const artifact = await Artifact.findOne({ _id: req.params.id, ...readableBy(userId) }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
    const leaving = req.params.userId === String(userId);
    if (accessOf(artifact, userId) !== 'owner' && !leaving) {
      return res.status(403).json({ error: 'Only the owner can change who this item is shared with.', code: 'ARTIFACT_OWNER_ONLY' });
    }
    const removed = (artifact.sharedWith || []).some((entry) => String(entry.userId) === req.params.userId);
    const updated = await Artifact.findOneAndUpdate(
      { _id: artifact._id, userId: artifact.userId },
      { $pull: { sharedWith: { userId: req.params.userId } } },
      { new: true, timestamps: false },
    ).lean();
    res.json({ success: true, removed, artifact: updated && !leaving ? forViewer(updated, userId) : null });
  } catch (error) { next(error); }
}

module.exports = {
  shareArtifact,
  unshareArtifact,
  listArtifacts,
  getArtifact,
  createArtifact,
  uploadArtifact,
  updateArtifact,
  deleteArtifact,
};
