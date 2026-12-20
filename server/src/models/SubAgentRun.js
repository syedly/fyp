const { Schema, model } = require('mongoose');

const SUBAGENT_STATUSES = ['queued', 'running', 'completed', 'failed'];
const FINISHED_STATUSES = ['completed', 'failed'];
const STEP_KINDS = ['thought', 'tool', 'output'];
// The most recent steps kept per run; older ones are dropped as new ones arrive.
const MAX_STEPS = 60;
const MAX_RUN_ARTIFACTS = 10;

// One concise entry of a sub-agent's progress: a thinking summary, a tool it used, or its output.
const stepSchema = new Schema({
  kind: { type: String, enum: STEP_KINDS, required: true },
  text: { type: String, required: true, maxlength: 4000 },
  ts: { type: Date, default: Date.now },
}, { _id: false });

// A sub-agent the chat assistant started for one part of a larger task. It runs in the AI engine in the
// background; the chat message that started it keeps a short reference ({ id, title, role, status }).
const subAgentRunSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  threadId: { type: Schema.Types.ObjectId, ref: 'ChatThread', default: null },
  // The assistant reply that started it (an id the AI engine gives each reply).
  messageId: { type: String, default: '', maxlength: 64 },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  role: { type: String, required: true, trim: true, maxlength: 60 },
  instruction: { type: String, required: true, maxlength: 4000 },
  pinnedArtifactIds: { type: [{ type: String, match: /^[a-f0-9]{24}$/ }], default: [] },
  status: { type: String, enum: SUBAGENT_STATUSES, default: 'queued' },
  steps: { type: [stepSchema], default: [] },
  resultSummary: { type: String, default: '', maxlength: 20000 },
  artifactIds: { type: [{ type: String, match: /^[a-f0-9]{24}$/ }], default: [] },
  error: { type: String, default: '', maxlength: 500 },
}, { timestamps: true });

subAgentRunSchema.index({ userId: 1, threadId: 1, createdAt: 1 });
subAgentRunSchema.index({ userId: 1, status: 1 });

module.exports = model('SubAgentRun', subAgentRunSchema);
module.exports.FINISHED_STATUSES = FINISHED_STATUSES;
module.exports.MAX_RUN_ARTIFACTS = MAX_RUN_ARTIFACTS;
module.exports.MAX_STEPS = MAX_STEPS;
module.exports.STEP_KINDS = STEP_KINDS;
module.exports.SUBAGENT_STATUSES = SUBAGENT_STATUSES;
