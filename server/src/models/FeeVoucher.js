const { Schema, model } = require('mongoose');

/**
 * A fee voucher (challan) issued to one student. Status: Unpaid → Partial → Paid, or Cancelled.
 * "Overdue" and the running late fine are computed (services/finance.js); the fine is frozen into
 * fineAmount when the voucher is fully paid or the fine is waived.
 */
const feeVoucherSchema = new Schema(
  {
    voucherNo: { type: String, required: true, unique: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    feeStructureId: { type: Schema.Types.ObjectId, ref: 'FeeStructure', default: null, index: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', default: null, index: true },
    title: { type: String, required: true },
    items: [{ _id: false, head: { type: String, required: true }, amount: { type: Number, required: true, min: 0 } }],
    amount: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    lateFinePerDay: { type: Number, default: 0, min: 0 },
    maxFine: { type: Number, default: 0, min: 0 },
    fineAmount: { type: Number, default: null },
    fineWaived: { type: Boolean, default: false },
    issueDate: { type: Date, default: Date.now },
    dueDate: { type: Date, required: true, index: true },
    paidAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['Unpaid', 'Partial', 'Paid', 'Cancelled'], default: 'Unpaid', index: true },
    paidAt: Date,
    remarks: { type: String, default: '' },
    issuedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// One live voucher per student, structure and semester (bulk generation can be re-run safely).
feeVoucherSchema.index(
  { studentId: 1, feeStructureId: 1, semesterId: 1 },
  { unique: true, partialFilterExpression: { feeStructureId: { $type: 'objectId' }, status: { $in: ['Unpaid', 'Partial', 'Paid'] } } },
);

module.exports = model('FeeVoucher', feeVoucherSchema);
