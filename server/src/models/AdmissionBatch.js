const { Schema, model } = require('mongoose');

/**
 * The students admitted into one degree program in one admission term (e.g. BSCS Fall 2027 = BSCS-F27).
 * A student stays in their admission batch for the whole degree (it never changes when they move to a later semester).
 * `lastSeq` is the roll-number counter of the batch: it only ever goes up, so a roll number is never handed out twice,
 * even after a student leaves (services/rollNumbers).
 */
const admissionBatchSchema = new Schema(
  {
    batchCode: { type: String, required: true, unique: true, uppercase: true, trim: true }, // BSCS-F27
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true }, // the admission term
    facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', default: null },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    season: { type: String, enum: ['Fall', 'Spring'], required: true },
    admissionYear: { type: Number, required: true }, // calendar year of the admission term (Fall 2027 → 2027)
    durationYears: { type: Number, required: true, min: 1, max: 10 },
    totalSemesters: { type: Number, required: true, min: 1, max: 20 },
    expectedGraduationYear: { type: Number, required: true },
    lastSeq: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['Active', 'Graduated', 'Closed'], default: 'Active', index: true },
  },
  { timestamps: true },
);

admissionBatchSchema.index({ programId: 1, sessionId: 1 }, { unique: true });

module.exports = model('AdmissionBatch', admissionBatchSchema);
