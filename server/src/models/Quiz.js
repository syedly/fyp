const { Schema, model } = require('mongoose');

const quizSchema = new Schema({
  title: { type: String, required: true },
  accessCode: { type: String, unique: true, sparse: true, index: true },
  creatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  creatorRole: { type: String, enum: ['Student', 'Teacher'], required: true },
  mode: { type: String, enum: ['teacher-led', 'peer-to-peer'], required: true },
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
  sourceType: { type: String, enum: ['pdf', 'url', 'youtube', 'prompt', 'manual'], required: true },
  aiModel: { type: String, default: null }, // Gemini model that generated the quiz (null for manual quizzes)
  // Spec v2 Phase 13: an AI quiz made while the AI setting is "review" needs the teacher's approval before it goes live / is shared.
  aiReview: { type: new Schema({ required: Boolean, approvedAt: Date }, { _id: false }), default: undefined },
  questions: [{
    questionText: { type: String, required: true },
    options: { type: [String], required: true },
    correctOptionIndex: { type: Number, required: true },
    explanation: String,
  }],
  sharedWithEmails: [String],
  // Combined course of a merged class: only students of these original offerings may take it (empty = everyone).
  targetOfferingIds: [{ type: Schema.Types.ObjectId, ref: 'CourseOffering' }],
  isLive: { type: Boolean, default: false },
  endedAt: { type: Date, default: null }, // set when a teacher ends the live quiz (short grace period for auto-submits)
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Quiz', quizSchema);
