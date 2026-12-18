const { Schema, model } = require('mongoose');

/**
 * An admission application from a prospective student (public form or entered by the Admission office).
 * Submitted → UnderReview → Approved (creates the student account and enrolls them) / Rejected.
 */
const admissionApplicationSchema = new Schema(
  {
    applicationNo: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200, index: true },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    cnic: { type: String, trim: true, maxlength: 20, default: '' },
    dateOfBirth: Date,
    gender: { type: String, enum: ['Male', 'Female', 'Other', ''], default: '' },
    address: { type: String, trim: true, maxlength: 500, default: '' },
    previousQualification: { type: String, trim: true, maxlength: 200, default: '' },
    marksPercent: { type: Number, min: 0, max: 100 },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
    source: { type: String, enum: ['online', 'office'], default: 'online' },
    status: { type: String, enum: ['Submitted', 'UnderReview', 'Approved', 'Rejected'], default: 'Submitted', index: true },
    remarks: { type: String, default: '' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    // Filled on approval.
    studentUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
    enrolledOfferings: { type: Number, default: 0 },
    // Online applications: the applicant proved they own the email (verification code).
    emailVerified: { type: Boolean, default: false },
    // Emails sent to the applicant (received, under review, rejected, approved), newest last.
    emails: [{ _id: false, kind: String, at: Date, sent: Boolean, error: String }],
  },
  { timestamps: true },
);

module.exports = model('AdmissionApplication', admissionApplicationSchema);
