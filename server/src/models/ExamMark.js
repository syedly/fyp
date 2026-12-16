const { Schema, model } = require('mongoose');

/** A student's marks in one exam. `absent` counts as 0. */
const examMarkSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    marks: { type: Number, default: null, min: 0 },
    absent: { type: Boolean, default: false },
    enteredBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

examMarkSchema.index({ examId: 1, studentId: 1 }, { unique: true });

module.exports = model('ExamMark', examMarkSchema);
