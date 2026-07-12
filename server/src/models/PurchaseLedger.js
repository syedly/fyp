const { Schema, model } = require('mongoose');

const purchaseLedgerSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  stripeCheckoutSessionId: { type: String, required: true, unique: true },
  stripePaymentIntentId: String,
  amountPaidCents: Number,
  status: { type: String, enum: ['pending', 'completed', 'failed'], default: 'pending' },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('PurchaseLedger', purchaseLedgerSchema);
