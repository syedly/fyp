const { Schema, model } = require('mongoose');

const APPLICATION_TYPES = ['Leave', 'Complaint', 'Certificate', 'General'];
const APPLICATION_STATUSES = ['Submitted', 'InReview', 'Approved', 'Rejected', 'Withdrawn'];
const CERTIFICATE_TYPES = ['Enrollment', 'Character', 'Transcript', 'Degree', 'Other'];
const LEAVE_TYPES = ['Sick', 'Family', 'Marriage ceremony', 'Bereavement', 'Emergency', 'Personal', 'Other'];

/**
 * A student's application, routed to one Sub Admin office.
 * Submitted → InReview → Approved / Rejected (with remarks); the student may withdraw while it is Submitted.
 */
const applicationSchema = new Schema(
  {
    applicationNo: { type: String, required: true, unique: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: APPLICATION_TYPES, required: true },
    office: { type: String, required: true, index: true },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    details: { type: String, required: true, maxlength: 5000 },
    // Leave
    fromDate: Date,
    toDate: Date,
    leaveType: { type: String, enum: [...LEAVE_TYPES, null], default: null },
    // Filled when the leave is approved: how many class registers / makeup sessions were marked Approved Leave.
    leaveImpact: { classes: Number, makeups: Number, teachers: Number, appliedAt: Date },
    // Certificate
    certificateType: { type: String, enum: [...CERTIFICATE_TYPES, null], default: null },
    status: { type: String, enum: APPLICATION_STATUSES, default: 'Submitted', index: true },
    remarks: { type: String, default: '' },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
    history: [{
      _id: false, status: String, office: String, remarks: String, by: { type: Schema.Types.ObjectId, ref: 'User' }, byName: String, at: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true },
);

applicationSchema.index({ office: 1, status: 1, createdAt: -1 });

module.exports = model('Application', applicationSchema);
module.exports.APPLICATION_TYPES = APPLICATION_TYPES;
module.exports.APPLICATION_STATUSES = APPLICATION_STATUSES;
module.exports.CERTIFICATE_TYPES = CERTIFICATE_TYPES;
module.exports.LEAVE_TYPES = LEAVE_TYPES;
