const { Schema, model } = require('mongoose');

const scheduleSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  prompt: { type: String, required: true, trim: true, maxlength: 4000 },
  cronExpression: { type: String, required: true, trim: true, maxlength: 100 },
  timezone: { type: String, default: 'Asia/Karachi', trim: true, maxlength: 100 },
  scheduleType: { type: String, enum: ['user', 'system'], default: 'user' },
  status: { type: String, enum: ['active', 'paused'], default: 'active' },
  threadId: { type: Schema.Types.ObjectId, ref: 'ChatThread', default: null },
  lastRunAt: { type: Date, default: null },
  nextRunAt: { type: Date, default: null },
  lastStatus: { type: String, enum: ['success', 'failed', 'dry_run', null], default: null },
  lastError: { type: String, default: '', maxlength: 2000 },
  createdBy: { type: String, enum: ['ui', 'ai_tool', 'system'], default: 'ui' },
  lockToken: { type: String, default: '', select: false },
  lockUntil: { type: Date, default: null, select: false },
}, { timestamps: true });

scheduleSchema.index({ userId: 1, createdAt: -1 });
scheduleSchema.index({ status: 1, nextRunAt: 1 });

module.exports = model('Schedule', scheduleSchema);
