const { Schema, model } = require('mongoose');

/** A payment against a fee voucher: recorded by the Accounts office, or online by the student. */
const feePaymentSchema = new Schema(
  {
    receiptNo: { type: String, required: true, unique: true },
    voucherId: { type: Schema.Types.ObjectId, ref: 'FeeVoucher', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: ['Cash', 'Bank', 'Cheque', 'Online'], required: true },
    // Bank slip / cheque number, or the online checkout session (unique, so a replayed webhook pays once).
    reference: { type: String, default: '' },
    onlineSessionId: { type: String, default: undefined },
    paidAt: { type: Date, default: Date.now },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

feePaymentSchema.index({ onlineSessionId: 1 }, { unique: true, partialFilterExpression: { onlineSessionId: { $type: 'string' } } });

module.exports = model('FeePayment', feePaymentSchema);
