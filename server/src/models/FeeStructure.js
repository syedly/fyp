const { Schema, model } = require('mongoose');

/** Fees for one program and semester number (optionally one session's intake). Amounts in whole rupees. */
const feeStructureSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    semesterNumber: { type: Number, required: true, min: 1, max: 12 },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
    items: [{ _id: false, head: { type: String, required: true, trim: true }, amount: { type: Number, required: true, min: 0 } }],
    total: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'PKR' },
    // Days after issue when the voucher falls due, and the late fine after that.
    dueDays: { type: Number, default: 14, min: 0, max: 120 },
    lateFinePerDay: { type: Number, default: 100, min: 0 },
    maxFine: { type: Number, default: 3000, min: 0 },
    status: { type: String, enum: ['Active', 'Archived'], default: 'Active', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

feeStructureSchema.index({ programId: 1, semesterNumber: 1, sessionId: 1 }, { unique: true, partialFilterExpression: { status: 'Active' } });

module.exports = model('FeeStructure', feeStructureSchema);
