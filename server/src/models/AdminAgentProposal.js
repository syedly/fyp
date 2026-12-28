const { Schema, model } = require('mongoose');

/**
 * A high-risk action the admin AI assistant wants to run (delete an account, send email, grant admin access,
 * suspend a site, ...). It runs only when the same admin presses Confirm on the card in the app
 * (POST /api/admin-agent/proposals/:id/confirm); the AI itself has no way to confirm. Proposals expire.
 */
const adminAgentProposalSchema = new Schema({
  adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tool: { type: String, required: true, trim: true, maxlength: 60 },
  // The validated tool input, run exactly as shown on the card.
  args: { type: Schema.Types.Mixed, required: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  summary: { type: String, default: '', trim: true, maxlength: 2000 },
  // Why this needs a confirmation, shown on the card.
  risk: { type: String, default: '', trim: true, maxlength: 300 },
  targetType: { type: String, default: '', trim: true, maxlength: 40 },
  targetId: { type: String, default: '', trim: true, maxlength: 120 },
  status: { type: String, enum: ['pending', 'confirmed', 'cancelled', 'expired', 'failed'], default: 'pending', index: true },
  // What happened when it ran: a short result for the card (never secrets, except a one-time password the admin must see).
  result: { type: Schema.Types.Mixed, default: null },
  error: { type: String, default: '', maxlength: 2000 },
  expiresAt: { type: Date, required: true },
  decidedAt: { type: Date, default: null },
}, { timestamps: true });

adminAgentProposalSchema.index({ adminId: 1, createdAt: -1 });

module.exports = model('AdminAgentProposal', adminAgentProposalSchema);
