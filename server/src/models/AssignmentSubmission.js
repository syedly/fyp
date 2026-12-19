const { Schema, model } = require('mongoose');

const assignmentSubmissionSchema = new Schema({
  assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', required: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, required: true, maxlength: 30000 },
  originalFileName: { type: String, default: null, maxlength: 255 },
  submittedAt: { type: Date, default: Date.now },
  similarityReview: {
    comparedCount: { type: Number, default: 0 },
    matchingSubmissionId: { type: Schema.Types.ObjectId, ref: 'AssignmentSubmission', default: null },
    overlapPercent: { type: Number, default: 0 },
    matchingExcerpts: { type: [String], default: [] },
    checkedAt: { type: Date, default: null },
  },
  aiReview: {
    status: { type: String, enum: ['not-run', 'complete', 'unavailable'], default: 'not-run' },
    reviewNeeded: { type: Boolean, default: false },
    summary: { type: String, default: '' },
    observations: [{
      evidence: String,
      note: String,
    }],
    caveat: { type: String, default: '' },
    errorMessage: { type: String, default: '' },
    checkedAt: { type: Date, default: null },
  },
});

assignmentSubmissionSchema.index({ assignmentId: 1, studentId: 1 }, { unique: true });

module.exports = model('AssignmentSubmission', assignmentSubmissionSchema);
