const { Schema, model } = require('mongoose');

const aiProfileSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  provider: { type: String, enum: ['gemini', 'openrouter'], default: 'gemini' },
  model: { type: String, default: 'default', maxlength: 120 },
  effort: { type: String, enum: ['minimal', 'low', 'medium', 'high'], default: 'low' },
  openRouterKeyEncrypted: {
    ciphertext: { type: String, select: false },
    iv: { type: String, select: false },
    authTag: { type: String, select: false },
  },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = model('AIProfile', aiProfileSchema);
