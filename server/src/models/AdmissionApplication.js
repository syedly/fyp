const { Schema, model } = require('mongoose');

/**
 * An admission application from a prospective student (public form or entered by the Admission office).
 * Submitted → UnderReview → Accepted (the decision, emailed: come to the Admission department with your documents)
 * → Approved (admitted: the student account is created and enrolled). Rejected is possible until then.
 */
const DOCUMENTS = ['CNIC or B-Form', 'Matric result', 'Intermediate result', 'Photo', 'Domicile'];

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
    // Taken by the office when the applicant comes in with the documents.
    fatherName: { type: String, trim: true, maxlength: 120, default: '' },
    guardianPhone: { type: String, trim: true, maxlength: 30, default: '' },
    documents: [{ type: String, enum: DOCUMENTS }],
    // The visit an accepted applicant is asked to make: university (Pakistan) date and time as written, and what to bring.
    visitDate: { type: String, default: '' }, // YYYY-MM-DD
    visitTime: { type: String, default: '' }, // HH:MM, 24 hours
    requiredDocuments: { type: [{ type: String, enum: DOCUMENTS }], default: undefined },
    otherDocuments: { type: String, trim: true, maxlength: 200, default: '' },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
    source: { type: String, enum: ['online', 'office'], default: 'online' },
    status: { type: String, enum: ['Submitted', 'UnderReview', 'Accepted', 'Approved', 'Rejected'], default: 'Submitted', index: true },
    remarks: { type: String, default: '' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    // Filled on approval.
    studentUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
    enrolledOfferings: { type: Number, default: 0 },
    // Online applications: the applicant proved they own the email (verification code).
    emailVerified: { type: Boolean, default: false },
    // Emails sent to the applicant (received, under review, rejected, approved, or a message of the office), newest last.
    emails: [{ _id: false, kind: String, at: Date, sent: Boolean, error: String, subject: String, message: String, by: { type: Schema.Types.ObjectId, ref: 'User' } }],
  },
  { timestamps: true },
);

module.exports = model('AdmissionApplication', admissionApplicationSchema);
module.exports.DOCUMENTS = DOCUMENTS;
