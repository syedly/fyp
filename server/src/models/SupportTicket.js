const { Schema, model } = require('mongoose');

const TICKET_CATEGORIES = ['Account & login', 'Network & Wi-Fi', 'LMS / Feham', 'Email', 'Hardware', 'Software', 'Other'];

/** IT support ticket from any user; the IT office works it. Internal notes are hidden from the requester. */
const supportTicketSchema = new Schema(
  {
    ticketNo: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    category: { type: String, enum: TICKET_CATEGORIES, required: true },
    priority: { type: String, enum: ['Low', 'Normal', 'High', 'Urgent'], default: 'Normal' },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, maxlength: 5000 },
    status: { type: String, enum: ['Open', 'InProgress', 'Resolved', 'Closed'], default: 'Open', index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    comments: [{
      by: { type: Schema.Types.ObjectId, ref: 'User' }, byName: String, byRole: String,
      body: { type: String, maxlength: 5000 }, internal: { type: Boolean, default: false }, at: { type: Date, default: Date.now },
    }],
    resolvedAt: Date,
  },
  { timestamps: true },
);

module.exports = model('SupportTicket', supportTicketSchema);
module.exports.TICKET_CATEGORIES = TICKET_CATEGORIES;
