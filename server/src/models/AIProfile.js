const { Schema, model } = require('mongoose');

const encryptedKeySchema = new Schema({
  ciphertext: { type: String, select: false },
  iv: { type: String, select: false },
  authTag: { type: String, select: false },
}, { _id: false });

const aiProfileSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  provider: { type: String, enum: ['gemini', 'openai', 'anthropic', 'openrouter', 'custom'], default: 'gemini' },
  model: { type: String, default: 'default', maxlength: 120 },
  effort: { type: String, enum: ['minimal', 'low', 'medium', 'high'], default: 'low' },
  customBaseUrl: { type: String, default: '', maxlength: 500 },
  providerKeys: {
    gemini: { type: encryptedKeySchema },
    openai: { type: encryptedKeySchema },
    anthropic: { type: encryptedKeySchema },
    openrouter: { type: encryptedKeySchema },
    custom: { type: encryptedKeySchema },
  },
  // Kept readable for profiles created by the original OpenRouter-only settings.
  openRouterKeyEncrypted: {
    ciphertext: { type: String, select: false },
    iv: { type: String, select: false },
    authTag: { type: String, select: false },
  },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = model('AIProfile', aiProfileSchema);
