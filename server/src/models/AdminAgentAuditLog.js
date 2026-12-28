const { Schema, model } = require('mongoose');

/**
 * Append-only record of every write action the admin AI assistant proposed, ran, or was refused (spec: the
 * admin_agent_audit_logs table). Rows are never edited or deleted: the update and delete hooks below refuse.
 *
 * payloadJson is the validated tool input as JSON, with secrets removed (see services/adminAgent/audit.js).
 */
const RESULT_STATUS = ['success', 'failed', 'denied', 'pending_confirmation', 'cancelled', 'expired'];

const adminAgentAuditLogSchema = new Schema({
  adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  action: { type: String, required: true, trim: true, maxlength: 60 },
  targetType: { type: String, default: '', trim: true, maxlength: 40 },
  targetId: { type: String, default: '', trim: true, maxlength: 120 },
  payloadJson: { type: String, default: '{}', maxlength: 20000 },
  resultStatus: { type: String, enum: RESULT_STATUS, required: true },
  error: { type: String, default: '', maxlength: 2000 },
  // How it ran: straight from the AI chat, or after the admin pressed Confirm on the proposal card.
  via: { type: String, enum: ['ai_chat', 'confirmation'], default: 'ai_chat' },
  proposalId: { type: Schema.Types.ObjectId, ref: 'AdminAgentProposal', default: null },
}, {
  collection: 'admin_agent_audit_logs',
  timestamps: { createdAt: true, updatedAt: false },
});

adminAgentAuditLogSchema.index({ createdAt: -1 });
adminAgentAuditLogSchema.index({ action: 1, createdAt: -1 });

function immutable() {
  throw new Error('Admin agent audit logs are append-only and cannot be changed or deleted.');
}
for (const op of [
  'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace',
  'deleteOne', 'deleteMany', 'findOneAndDelete',
]) {
  adminAgentAuditLogSchema.pre(op, immutable);
}
adminAgentAuditLogSchema.pre('save', function onlyNew() {
  if (!this.isNew) immutable();
});

module.exports = model('AdminAgentAuditLog', adminAgentAuditLogSchema);
module.exports.RESULT_STATUS = RESULT_STATUS;
