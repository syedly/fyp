const { Schema, model } = require('mongoose');

const userMemorySchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true, maxlength: 120 },
  category: {
    type: String,
    enum: ['preference', 'weak_topic', 'strong_topic', 'goal', 'fact'],
    required: true,
  },
  content: { type: String, required: true, trim: true, maxlength: 400 },
  source: { type: String, enum: ['chat', 'quiz'], required: true },
  updatedAt: { type: Date, default: Date.now },
});

userMemorySchema.index(
  { userId: 1, key: 1 },
  { unique: true, name: 'user_memory_user_key' },
);
userMemorySchema.index(
  { userId: 1, updatedAt: -1 },
  { name: 'user_memory_user_updated' },
);

module.exports = model('UserMemory', userMemorySchema);
