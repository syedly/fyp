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
  },
  { timestamps: true },
);

submissionSchema.index({ assignmentId: 1, studentId: 1 }, { unique: true });

module.exports = model('Submission', submissionSchema);
