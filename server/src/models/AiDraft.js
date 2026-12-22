const { Schema, model } = require('mongoose');

/**
 * Content written by the teacher AI assistant (spec v2 Phase 13): questions, an assignment, a lecture outline, a
 * lesson plan or a question paper. The teacher edits it; Draft → Approved → Published (as a quiz or assignment),
 * or Discarded. With the "review" AI setting, only an Approved draft can be published.
 */
const itemSchema = new Schema({
  type: { type: String, enum: ['section', 'point', 'mcq', 'short', 'long'], required: true },
  text: { type: String, required: true, maxlength: 4000 },
  options: { type: [String], default: undefined },
  answerIndex: { type: Number, default: null },
  answer: { type: String, default: '', maxlength: 4000 },
  marks: { type: Number, default: null },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard', null], default: null },
}, { _id: false });

const aiDraftSchema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['mcq', 'short', 'long', 'assignment', 'outline', 'lesson-plan', 'paper', 'custom'], required: true },
    title: { type: String, required: true, maxlength: 200 },
    summary: { type: String, default: '', maxlength: 4000 },
    difficultyAdvice: { type: String, default: '', maxlength: 4000 },
    request: {
      topic: String, subject: String, level: String, instructions: String, difficulty: String, count: Number, totalMarks: Number, minutes: Number,
      offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', default: null },
    },
    items: { type: [itemSchema], default: [] },
    model: { type: String, default: null },
    status: { type: String, enum: ['Draft', 'Approved', 'Published', 'Discarded'], default: 'Draft', index: true },
    edited: { type: Boolean, default: false },
    approvedAt: { type: Date, default: null },
    published: {
      type: new Schema({ as: { type: String, enum: ['quiz', 'assignment'] }, id: Schema.Types.ObjectId, courseId: Schema.Types.ObjectId, at: Date }, { _id: false }),
      default: null,
    },
  },
  { timestamps: true },
);

module.exports = model('AiDraft', aiDraftSchema);
