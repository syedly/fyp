const path = require('path');
const mongoose = require('mongoose');
const Artifact = require('../models/Artifact');
const ChatThread = require('../models/ChatThread');
const Schedule = require('../models/Schedule');
const { workspaceFileType } = require('../services/fileSignatures');
const { isWorkspaceFileUrl, removeFile, storeFile } = require('../services/mediaStorage');

const { MAX_ARTIFACT_CONTENT_CHARS } = Artifact;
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
  const owned = await Artifact.exists({ userId, fileUrl, source: 'upload' });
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

async function listArtifacts(req, res, next) {
  try {
    const filter = { userId: req.user.sub };
    if (req.query.type) filter.type = oneOrMany(req.query.type);
    if (req.query.source) filter.source = oneOrMany(req.query.source);
    if (req.query.threadId) filter.threadId = req.query.threadId;
    // "ids" refreshes known items (pinned chat chips): only the user's own, in one request.
    if (req.query.ids) filter._id = oneOrMany(req.query.ids);
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (search) {
      const matches = () => mongoose.trusted({ $regex: escapeRegex(search), $options: 'i' });
      filter.$or = [
        { title: matches() },
        { tags: matches() },
        { originalFilename: matches() },
        { content: matches() },
      ];
    }
    const artifacts = await Artifact.find(filter)
      .select('-content')
      .sort({ updatedAt: -1 })
      .limit(LIST_LIMIT)
      .lean();
    res.json({ artifacts });
  } catch (error) { next(error); }
}

async function getArtifact(req, res, next) {
  try {
    const artifact = await Artifact.findOne({ _id: req.params.id, userId: req.user.sub }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
    res.json({ artifact });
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

    // Cloudinary when configured (falling back to this server if it refuses the file), else local.
    stored = await storeFile('workspace', req.file.buffer, fileType);
    const artifact = await Artifact.create({
      userId: req.user.sub,
      source: 'upload',
      type: 'file',
      title: req.body.title?.trim() || titleFromFilename(originalFilename),
      // Text files keep their text so search and chat can read them; other files keep only metadata.
      content: (fileType.text || '').slice(0, MAX_ARTIFACT_CONTENT_CHARS),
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

// Changes the item in place and raises its version; it never creates a copy.
async function updateArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const artifact = await Artifact.findOne({ _id: req.params.id, userId }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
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
    if (artifact.source === 'upload' && [content, appendContent, fileUrl].some((value) => value !== undefined)) {
      return res.status(400).json({
        error: 'Uploaded files are read-only. You can rename them or change their tags.',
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
    if (!Object.keys(changes).length) return res.json({ artifact, updated: false });
    if ((changes.content ?? artifact.content).length > MAX_ARTIFACT_CONTENT_CHARS) {
      return res.status(413).json({
        error: `This item would exceed ${MAX_ARTIFACT_CONTENT_CHARS.toLocaleString('en-US')} characters.`,
        code: 'ARTIFACT_TOO_LARGE',
      });
    }
    if (!(changes.content ?? artifact.content).trim() && !(changes.fileUrl ?? artifact.fileUrl)) {
      return res.status(400).json({ error: 'A Workspace item needs content or a file.', code: 'VALIDATION_ERROR' });
    }

    const updated = await Artifact.findOneAndUpdate(
      { _id: artifact._id, userId, version: artifact.version },
      { $set: changes, $inc: { version: 1 } },
      { new: true, runValidators: true },
    ).lean();
    if (!updated) {
      return res.status(409).json({
        error: 'This item was changed by another update. Reload it and try again.',
        code: 'ARTIFACT_VERSION_CONFLICT',
      });
    }
    res.json({ artifact: updated, updated: true });
  } catch (error) { next(error); }
}

async function deleteArtifact(req, res, next) {
  try {
    const userId = req.user.sub;
    const artifact = await Artifact.findOneAndDelete({ _id: req.params.id, userId }).lean();
    if (!artifact) return res.status(404).json({ error: 'Workspace item not found' });
    const id = String(artifact._id);
    // Chats stop pointing at (or pinning) the deleted item, so neither they nor model context offer it.
    await ChatThread.updateMany(
      {
        userId,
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
    // Only uploads own their file: a saved diagram points at a chat image that the chat still shows.
    if (artifact.source === 'upload' && artifact.fileUrl) {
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

module.exports = {
  listArtifacts,
  getArtifact,
  createArtifact,
  uploadArtifact,
  updateArtifact,
  deleteArtifact,
};
