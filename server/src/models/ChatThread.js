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

const messageSchema = new Schema({
  role: { type: String, enum: ['user', 'assistant'], required: true },
  text: { type: String, required: true, maxlength: 30000 },
  thinking: { type: String, maxlength: 30000 },
  thinkingStatus: { type: String, enum: ['available', 'unavailable'] },
  provider: { type: String, enum: ['gemini', 'openai', 'anthropic', 'openrouter', 'custom'] },
  attachmentNames: [{ type: String, maxlength: 255 }],
  sources: [sourceSchema],
  warnings: [{ type: String, maxlength: 1000 }],
  quizCreated: { type: quizCardSchema, default: undefined },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const chatThreadSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, maxlength: 80 },
  messages: { type: [messageSchema], default: [] },
}, { timestamps: true });

chatThreadSchema.index({ userId: 1, updatedAt: -1 });

module.exports = model('ChatThread', chatThreadSchema);
