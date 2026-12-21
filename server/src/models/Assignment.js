const { Schema, model } = require('mongoose');

/** A graded assignment in an LMS course (for an offering: the allocated teacher's course). */
const assignmentSchema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    dueAt: { type: Date, required: true },
    totalMarks: { type: Number, required: true, min: 1, max: 1000 },
    // Late work is accepted (and flagged) only when this is on.
    allowLate: { type: Boolean, default: false },
    attachment: {
      storedName: { type: String, select: false },
      originalName: String,
      mimeType: String,
      size: Number,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Combined course of a merged class: only students of these original offerings get it (empty = everyone).
    targetOfferingIds: { type: [{ type: Schema.Types.ObjectId, ref: 'CourseOffering' }], default: [] },
  },
  { timestamps: true },
);

module.exports = model('Assignment', assignmentSchema);
