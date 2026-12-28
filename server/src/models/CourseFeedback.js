const { Schema, model } = require('mongoose');

/** The questions of the end-of-course survey (1 = strongly disagree … 5 = strongly agree). */
const FEEDBACK_QUESTIONS = [
  { key: 'content', text: 'The course content was clear and well organised' },
  { key: 'teaching', text: 'The teacher explained topics clearly' },
  { key: 'engagement', text: 'The teacher encouraged questions and was available for help' },
  { key: 'assessment', text: 'Assignments, quizzes and marking were fair' },
  { key: 'overall', text: 'Overall, I am satisfied with this course' },
];
const rating = { type: Number, required: true, min: 1, max: 5, validate: { validator: Number.isInteger, message: 'must be a whole number 1–5' } };

/**
 * One student's feedback on one course offering. studentId is kept only so a student answers once; it is never
 * returned to teachers or the office (they see averages and comments, and only past the minimum response count).
 */
const courseFeedbackSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    ratings: Object.fromEntries(FEEDBACK_QUESTIONS.map((q) => [q.key, rating])),
    comment: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true },
);
courseFeedbackSchema.index({ offeringId: 1, studentId: 1 }, { unique: true });

module.exports = model('CourseFeedback', courseFeedbackSchema);
module.exports.FEEDBACK_QUESTIONS = FEEDBACK_QUESTIONS;
