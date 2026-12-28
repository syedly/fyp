const { Schema, model } = require('mongoose');

/** One student's work for an assignment. Resubmitting replaces it until it is graded. */
const submissionSchema = new Schema(
  {
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // The student's own (original) course offering, when known (always set in a merged class's combined course).
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', default: null, index: true },
    text: { type: String, default: '' },
    file: {
      storedName: { type: String, select: false },
      originalName: String,
      mimeType: String,
      size: Number,
    },
    submittedAt: { type: Date, default: Date.now },
    isLate: { type: Boolean, default: false },
    status: { type: String, enum: ['Submitted', 'Graded'], default: 'Submitted' },
    marks: { type: Number, default: null },
    feedback: { type: String, default: '' },
    gradedAt: Date,
    gradedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    // For the teacher's "Check" (services/submissionReview). Never selected by default, so a student cannot see it.
    extractedText: { type: String, default: null, select: false }, // text of an attached PDF, read once
    similarityReview: {
      type: new Schema({
        comparedCount: Number,
        matchingStudentId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        overlapPercent: Number,
        matchingExcerpts: [String],
        checkedAt: Date,
      }, { _id: false }),
      select: false,
    },
    aiReview: {
      type: new Schema({
        status: { type: String, enum: ['complete', 'unavailable'] },
        reviewNeeded: Boolean,
        summary: String,
        observations: [{ _id: false, evidence: String, note: String }],
        caveat: String,
        errorMessage: String,
        checkedAt: Date,
      }, { _id: false }),
      select: false,
    },
  },
  { timestamps: true },
);

submissionSchema.index({ assignmentId: 1, studentId: 1 }, { unique: true });

module.exports = model('Submission', submissionSchema);
