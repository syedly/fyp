const { Schema, model } = require('mongoose');

/**
 * A message thread.
 * - direct: between two people (student ↔ teacher of one of their courses, teacher ↔ teacher, staff ↔ anyone).
 * - office: a person writes to an office inbox (e.g. Accounts); every Sub Admin of that office with
 *   'messaging.department.inbox' (and the Super Admin) can read and answer it.
 */
const conversationSchema = new Schema(
  {
    kind: { type: String, enum: ['direct', 'office'], required: true },
    participants: [{ type: Schema.Types.ObjectId, ref: 'User', index: true }],
    office: { type: String, default: null, index: true },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    lastMessage: { type: String, default: '' },
    lastSenderId: { type: Schema.Types.ObjectId, ref: 'User' },
    lastFromOffice: { type: Boolean, default: false },
    // When each reader last opened the thread (office staff share one entry keyed 'office').
    reads: [{ _id: false, key: String, at: Date }],
    status: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
  },
  { timestamps: true },
);

module.exports = model('Conversation', conversationSchema);
