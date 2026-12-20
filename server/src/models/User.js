const { Schema, model } = require('mongoose');
const { DEFAULT_ENABLED_SKILLS } = require('../services/skillCatalog');

const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['Student', 'Teacher'], required: true },
  purchasedBooks: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
  enrolledCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  teachingCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  enabledSkills: { type: [String], default: () => [...DEFAULT_ENABLED_SKILLS] },
  refreshTokenHash: { type: String, default: null },
  streak: { type: Number, default: 0 },
  lastActivityDate: { type: Date, default: null }, // last quiz submission, for the daily streak
  totalStudyMinutes: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('User', userSchema);
