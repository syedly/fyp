const { Schema, model } = require('mongoose');

/** Every admin decision on a student site: who, which exact version, what, and why. Append-only. */
const ACTIONS = ['approve', 'reject', 'request_changes', 'suspend'];

const siteModerationLogSchema = new Schema({
  siteId: { type: Schema.Types.ObjectId, ref: 'StudentSite', required: true, index: true },
  versionId: { type: Schema.Types.ObjectId, ref: 'SiteVersion', default: null },
  versionNumber: { type: Number, default: null },
  adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, enum: ACTIONS, required: true },
  note: { type: String, maxlength: 2000, default: '' },
}, { timestamps: { createdAt: true, updatedAt: false } });

siteModerationLogSchema.statics.ACTIONS = ACTIONS;

module.exports = model('SiteModerationLog', siteModerationLogSchema);
