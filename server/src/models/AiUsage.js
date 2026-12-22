const { Schema, model } = require('mongoose');

/**
 * One use of an AI feature (spec v2 Phase 13): who, which feature, what was asked for, whether it worked and how
 * long it took. Shown to the Super Admin on the AI usage page. Prompts and answers are not stored here.
 */
const aiUsageSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, required: true }, // Teacher, Student, SubAdmin, SuperAdmin
    feature: { type: String, required: true, index: true }, // quiz, practice, assistant, reports, chat
    action: { type: String, required: true, maxlength: 120 },
    status: { type: String, enum: ['ok', 'error', 'blocked'], default: 'ok', index: true },
    model: { type: String, default: null },
    ms: { type: Number, default: null },
    error: { type: String, default: '' },
    refId: { type: Schema.Types.ObjectId, default: null }, // quiz, draft or report created
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

aiUsageSchema.index({ createdAt: -1 });

module.exports = model('AiUsage', aiUsageSchema);
