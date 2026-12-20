const { Schema, model } = require('mongoose');

const sourceSchema = new Schema({
  title: { type: String, required: true, maxlength: 200 },
  url: { type: String, required: true, maxlength: 2000 },
}, { _id: false });

const quizCardSchema = new Schema({
  id: { type: String, required: true, maxlength: 24 },
  title: { type: String, required: true, maxlength: 200 },
  questionCount: { type: Number, required: true, min: 1, max: 20 },
  mode: { type: String, enum: ['teacher-led', 'peer-to-peer'] },
  path: { type: String, required: true, maxlength: 80 },
  accessCode: { type: String, maxlength: 6 },
}, { _id: false });

// A short pointer to a Workspace item created or updated by this reply; the content stays in Artifact.
const artifactRefSchema = new Schema({
  id: { type: String, required: true, match: /^[a-f0-9]{24}$/ },
  title: { type: String, required: true, maxlength: 160 },
  type: { type: String, enum: ['note', 'quiz', 'diagram', 'summary', 'code', 'file'], required: true },
  version: { type: Number, required: true, min: 1 },
  action: { type: String, enum: ['created', 'updated'], default: 'created' },
}, { _id: false });

// A Workspace item the user pinned to a message with "@" (as it was when pinned).
const pinnedRefSchema = new Schema({
  id: { type: String, required: true, match: /^[a-f0-9]{24}$/ },
  title: { type: String, required: true, maxlength: 160 },
  type: { type: String, enum: ['note', 'quiz', 'diagram', 'summary', 'code', 'file'], required: true },
  version: { type: Number, required: true, min: 1 },
}, { _id: false });

const contextUsageSchema = new Schema({
  usedTokens: { type: Number, min: 0 },
  maxTokens: { type: Number, default: 400000 },
  percentage: { type: Number, min: 0 },
  compacted: { type: Boolean, default: false },
  compacting: { type: Boolean, default: false },
  summaryTokens: { type: Number, min: 0 },
  recentMessagesTokens: { type: Number, min: 0 },
  systemAndMemoryTokens: { type: Number, min: 0 },
  recentMessageCount: { type: Number, min: 0 },
  summarizedUpTo: { type: Number, default: -1 },
}, { _id: false });

const messageSchema = new Schema({
  role: { type: String, enum: ['user', 'assistant'], required: true },
  text: { type: String, required: true, maxlength: 30000 },
  thinking: { type: String, maxlength: 30000 },
  thinkingStatus: { type: String, enum: ['available', 'unavailable'] },
  provider: { type: String, enum: ['gemini', 'openai', 'anthropic', 'openrouter', 'custom'] },
  attachmentNames: [{ type: String, maxlength: 255 }],
  sources: [sourceSchema],
  warnings: [{ type: String, maxlength: 1000 }],
  imageUrl: { type: String, maxlength: 300 },
  imageCaption: { type: String, maxlength: 300 },
  artifacts: { type: [artifactRefSchema], default: undefined },
  pinnedArtifacts: { type: [pinnedRefSchema], default: undefined },
  quizCreated: { type: quizCardSchema, default: undefined },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const chatThreadSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, maxlength: 80 },
  messages: { type: [messageSchema], default: [] },
  // The chat's current "@" pins, restored to the composer when the chat is reopened.
  pinnedArtifacts: { type: [pinnedRefSchema], default: undefined },
  summary: { type: String, default: '', maxlength: 30000 },
  summarizedUpTo: { type: Number, default: -1 },
  lastContextUsage: { type: contextUsageSchema, default: undefined },
  compacting: { type: Boolean, default: false },
  compactionError: { type: String, default: '', maxlength: 500 },
}, { timestamps: true });

chatThreadSchema.index({ userId: 1, updatedAt: -1 });

module.exports = model('ChatThread', chatThreadSchema);
