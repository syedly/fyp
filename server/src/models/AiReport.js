const { Schema, model } = require('mongoose');

/**
 * A student's AI academic report (spec v2 Phase 13): the records it was based on (a snapshot, so the student can
 * see exactly what the AI was given) and the analysis. Only subjects in the snapshot survive in the analysis.
 */
const aiReportSchema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    data: { type: Schema.Types.Mixed, required: true },
    analysis: { type: Schema.Types.Mixed, required: true },
    model: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

module.exports = model('AiReport', aiReportSchema);
