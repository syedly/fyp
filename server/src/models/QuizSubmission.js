const { Schema, model } = require('mongoose');

const quizSubmissionSchema = new Schema({
  quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', default: null },
  answers: [{ questionIndex: Number, selectedOptionIndex: Number }],
  score: { type: Number, required: true },
  flaggedForCheating: { type: Boolean, default: false },
  blurEventCount: { type: Number, default: 0 },
  submittedAt: { type: Date, default: Date.now },
  autoSubmitted: { type: Boolean, default: false },
});

quizSubmissionSchema.index({ quizId: 1, studentId: 1 }, { unique: true });

module.exports = model('QuizSubmission', quizSubmissionSchema);
