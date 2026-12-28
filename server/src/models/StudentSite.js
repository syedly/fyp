const { Schema, model } = require('mongoose');

/**
 * A student's personal website (AI Site Studio). One per student. The content lives in immutable SiteVersion
 * documents: draftVersionId is what the student is editing, submittedVersionId the exact version sent for review,
 * publishedVersionId the version an admin approved, which is the only one ever served at /org/<slug>.
 *
 * status:
 *  - draft: no submission waiting (a previously approved version, if any, stays live)
 *  - pending_approval: submittedVersionId waits for an admin; editing withdraws it (back to draft)
 *  - published: the latest submission was approved and is live
 *  - rejected: the latest submission was rejected or sent back with changes requested (reviewNote)
 *  - suspended: taken offline by an admin; nothing is served until an admin approves a version again
 */
const STATUSES = ['draft', 'pending_approval', 'published', 'rejected', 'suspended'];

const studentSiteSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 40 },
  title: { type: String, trim: true, maxlength: 120, default: '' },
  status: { type: String, enum: STATUSES, default: 'draft', index: true },
  draftVersionId: { type: Schema.Types.ObjectId, ref: 'SiteVersion', default: null },
  submittedVersionId: { type: Schema.Types.ObjectId, ref: 'SiteVersion', default: null },
  publishedVersionId: { type: Schema.Types.ObjectId, ref: 'SiteVersion', default: null },
  // The admin's note with the last reject / request-changes / suspend decision, shown in the studio.
  reviewNote: { type: String, maxlength: 2000, default: '' },
  lastDecision: { type: String, enum: ['approve', 'reject', 'request_changes', 'suspend', null], default: null },
  submittedAt: { type: Date, default: null },
  publishedAt: { type: Date, default: null },
}, { timestamps: true });

studentSiteSchema.statics.STATUSES = STATUSES;

module.exports = model('StudentSite', studentSiteSchema);
