const { Schema, model } = require('mongoose');

const ARTIFACT_TYPES = ['note', 'quiz', 'diagram', 'summary', 'code', 'file'];
const ARTIFACT_SOURCES = ['ai', 'upload', 'schedule'];
const MAX_ARTIFACT_CONTENT_CHARS = 100000;

const artifactSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  threadId: { type: Schema.Types.ObjectId, ref: 'ChatThread', default: null },
  scheduleId: { type: Schema.Types.ObjectId, ref: 'Schedule', default: null },
  // Index of the chat message saved with "Save to Workspace", so saving it again is not a copy.
  messageIndex: { type: Number, min: 0, default: undefined },
  source: { type: String, enum: ARTIFACT_SOURCES, required: true },
  type: { type: String, enum: ARTIFACT_TYPES, required: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  content: { type: String, default: '', maxlength: MAX_ARTIFACT_CONTENT_CHARS },
  fileUrl: { type: String, default: '', maxlength: 300 },
  // Where an uploaded file is kept (mediaStorage.js): needed to delete it later.
  storageProvider: { type: String, enum: ['local', 'cloudinary'] },
  storageKey: { type: String, maxlength: 300 },
  resourceType: { type: String, enum: ['image', 'raw'] },
  mimeType: { type: String, maxlength: 120 },
  fileSize: { type: Number, min: 0 },
  originalFilename: { type: String, maxlength: 255 },
  version: { type: Number, default: 1, min: 1 },
  tags: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
}, { timestamps: true });

artifactSchema.index({ userId: 1, updatedAt: -1 });
// One Workspace item per saved chat message, even when "Save to Workspace" is clicked twice.
artifactSchema.index(
  { userId: 1, threadId: 1, messageIndex: 1 },
  { unique: true, partialFilterExpression: { messageIndex: { $exists: true } } },
);

module.exports = model('Artifact', artifactSchema);
module.exports.ARTIFACT_TYPES = ARTIFACT_TYPES;
module.exports.ARTIFACT_SOURCES = ARTIFACT_SOURCES;
module.exports.MAX_ARTIFACT_CONTENT_CHARS = MAX_ARTIFACT_CONTENT_CHARS;
