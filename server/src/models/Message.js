const { Schema, model } = require('mongoose');

const messageSchema = new Schema(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: String,
    senderRole: String,
    // Set when a Sub Admin answers for an office inbox.
    asOffice: { type: String, default: null },
    body: { type: String, required: true, maxlength: 5000 },
  },
  { timestamps: true },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

module.exports = model('Message', messageSchema);
