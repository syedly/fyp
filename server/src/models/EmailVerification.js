const { Schema, model } = require('mongoose');

/**
 * A one-time email code (admission form: proves the applicant owns the email before they can apply).
 * Only a hash of the code is stored; the document expires on its own (TTL index on expiresAt).
 */
const emailVerificationSchema = new Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    purpose: { type: String, enum: ['admission'], default: 'admission' },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 }, // wrong guesses for the current code
    sentAt: { type: Date, required: true }, // last send, for the resend cooldown
    sendsToday: { type: Number, default: 1 },
    sendsDay: { type: String, default: '' }, // YYYY-MM-DD of sendsToday
  },
  { timestamps: true },
);
emailVerificationSchema.index({ email: 1, purpose: 1 }, { unique: true });
// Keep the record for a day (send limits), then let MongoDB remove it.
emailVerificationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

module.exports = model('EmailVerification', emailVerificationSchema);
