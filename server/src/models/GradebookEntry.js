const { Schema, model } = require('mongoose');

const gradebookEntrySchema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
  score: { type: Number, required: true },
  source: { type: String, enum: ['auto', 'manual-override'], default: 'auto' },
  overriddenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = model('GradebookEntry', gradebookEntrySchema);
