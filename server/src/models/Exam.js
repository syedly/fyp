const { Schema, model } = require('mongoose');

/**
 * One assessment of an academic offering (midterm, final, sessional …) with its schedule and marks workflow.
 * marksStatus: Draft (teacher entering) → Submitted (locked for the teacher) → Published (students see marks).
 * The Examination office can return Submitted marks to Draft with remarks.
 */
const EXAM_TYPES = ['Midterm', 'Final', 'Sessional', 'Quiz', 'Lab', 'Project', 'Viva'];
const MARKS_STATUS = ['Draft', 'Submitted', 'Published'];

const examSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    type: { type: String, enum: EXAM_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    startsAt: { type: Date, required: true, index: true },
    durationMinutes: { type: Number, required: true, min: 5, max: 600 },
    endsAt: { type: Date, required: true },
    room: { type: String, trim: true, default: '' },
    totalMarks: { type: Number, required: true, min: 1, max: 1000 },
    // Share of the course total, in percent; an offering's exams must add up to 100 before results are published.
    weightage: { type: Number, required: true, min: 0, max: 100 },
    instructions: { type: String, default: '' },
    marksStatus: { type: String, enum: MARKS_STATUS, default: 'Draft', index: true },
    submittedAt: Date,
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewRemarks: { type: String, default: '' },
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = model('Exam', examSchema);
module.exports.EXAM_TYPES = EXAM_TYPES;
module.exports.MARKS_STATUS = MARKS_STATUS;
