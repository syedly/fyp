const { Schema, model } = require('mongoose');

const leaderboardEntrySchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  totalScore: { type: Number, default: 0 },
  streak: { type: Number, default: 0 },
  studyMinutes: { type: Number, default: 0 },
  rank: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = model('LeaderboardEntry', leaderboardEntrySchema);
