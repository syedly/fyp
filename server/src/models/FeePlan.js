const { Schema, model } = require('mongoose');

/**
 * An installment plan offered by the Accounts office (spec v2 Phase 12), e.g. full payment, two halves, four
 * monthly installments. A student picks one for a semester fee voucher; the voucher then carries the schedule.
 * percents (optional) splits the amount unevenly; it must have one entry per installment and add up to 100.
 */
const feePlanSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 300 },
    installments: { type: Number, required: true, min: 1, max: 12 },
    intervalMonths: { type: Number, default: 1, min: 0, max: 6 },
    percents: { type: [Number], default: undefined },
    // Only offered on vouchers of at least this amount (e.g. no installments for a Rs 1 500 transcript fee).
    minAmount: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true, index: true },
    order: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

feePlanSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = model('FeePlan', feePlanSchema);
