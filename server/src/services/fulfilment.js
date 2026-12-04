const PurchaseLedger = require('../models/PurchaseLedger');
const Product = require('../models/Product');
const User = require('../models/User');
const Course = require('../models/Course');

/**
 * Marks a pending purchase as paid and grants what it bought. Used by the Stripe webhook and by demo payments.
 * Idempotent: only a row that is still 'pending' is changed, so a replayed webhook or a double click grants nothing twice.
 * Returns the completed ledger row, or null if there was no pending row for this session.
 */
async function fulfilPurchase(checkoutSessionId, paymentIntentId = null) {
  const ledgerEntry = await PurchaseLedger.findOneAndUpdate(
    { stripeCheckoutSessionId: checkoutSessionId, status: 'pending' },
    { status: 'completed', stripePaymentIntentId: paymentIntentId },
    { returnDocument: 'after' }
  );
  if (!ledgerEntry) return null;

  const product = await Product.findById(ledgerEntry.productId);
  await User.findByIdAndUpdate(ledgerEntry.userId, { $addToSet: { purchasedBooks: ledgerEntry.productId } });
  if (product?.courseAccessGranted) {
    await Course.findByIdAndUpdate(product.courseAccessGranted, { $addToSet: { enrolledStudents: ledgerEntry.userId } });
    await User.findByIdAndUpdate(ledgerEntry.userId, { $addToSet: { enrolledCourses: product.courseAccessGranted } });
  }
  return ledgerEntry;
}

module.exports = { fulfilPurchase };
