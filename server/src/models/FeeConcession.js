const { Schema, model } = require('mongoose');

/**
 * A scholarship or fee concession for one student (spec v2 Phase 12): a percentage of the semester fee or a fixed
 * amount, for one semester or every semester. Applied as a discount on the student's semester fee vouchers when
 * they are issued, and on open vouchers when it is granted. Revoking it does not change vouchers already issued.
 */
const feeConcessionSchema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['Scholarship', 'Concession'], required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    percent: { type: Number, default: 0, min: 0, max: 100 },
    amount: { type: Number, default: 0, min: 0 },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', default: null },
    status: { type: String, enum: ['Active', 'Revoked'], default: 'Active', index: true },
    remarks: { type: String, default: '', maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = model('FeeConcession', feeConcessionSchema);
