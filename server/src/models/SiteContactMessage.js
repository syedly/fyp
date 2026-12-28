const { Schema, model } = require('mongoose');

/**
 * A message a visitor sent through the contact form of a student's live site (POST /org/<slug>/contact). The form
 * is built by the platform, never by the student or the AI; messages are plain text and only the site's owner sees
 * them (AI Site Studio → Messages, and a notification).
 */
const siteContactMessageSchema = new Schema({
  siteId: { type: Schema.Types.ObjectId, ref: 'StudentSite', required: true, index: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, trim: true, maxlength: 200, default: '' },
  message: { type: String, required: true, maxlength: 2000 },
  page: { type: String, maxlength: 30, default: '' },
}, { timestamps: { createdAt: true, updatedAt: false } });

siteContactMessageSchema.index({ studentId: 1, createdAt: -1 });

module.exports = model('SiteContactMessage', siteContactMessageSchema);
