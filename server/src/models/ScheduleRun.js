const { Schema, model } = require('mongoose');

const scheduleRunSchema = new Schema({
  scheduleId: { type: Schema.Types.ObjectId, ref: 'Schedule', required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  threadId: { type: Schema.Types.ObjectId, ref: 'ChatThread', required: true },
  status: { type: String, enum: ['success', 'failed', 'dry_run'], required: true },
  startedAt: { type: Date, required: true },
  finishedAt: { type: Date, default: null },
  summary: { type: String, default: '', maxlength: 4000 },
  error: { type: String, default: '', maxlength: 2000 },
}, { timestamps: true });

scheduleRunSchema.index({ scheduleId: 1, startedAt: -1 });
scheduleRunSchema.index({ userId: 1, startedAt: -1 });

module.exports = model('ScheduleRun', scheduleRunSchema);
