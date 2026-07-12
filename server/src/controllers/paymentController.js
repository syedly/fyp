const Product = require('../models/Product');
const PurchaseLedger = require('../models/PurchaseLedger');
const User = require('../models/User');
const Course = require('../models/Course');
const { getStripe, createCheckoutSession } = require('../services/stripe');

async function checkoutSession(req, res, next) {
  try {
    const { productId } = req.body;
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const user = await User.findById(req.user.sub);
    const url = await createCheckoutSession(user, product);
    res.json({ checkoutUrl: url });
  } catch (err) { next(err); }
}

async function handleWebhook(req, res, next) {
  const stripe = getStripe();
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers['stripe-signature'],
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    return res.status(400).send(`Webhook signature verification failed: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const ledgerEntry = await PurchaseLedger.findOneAndUpdate(
      { stripeCheckoutSessionId: session.id, status: 'pending' },
      { status: 'completed', stripePaymentIntentId: session.payment_intent },
      { new: true }
    );
    if (ledgerEntry) {
      const product = await Product.findById(ledgerEntry.productId);
      await User.findByIdAndUpdate(ledgerEntry.userId, { $addToSet: { purchasedBooks: ledgerEntry.productId } });
      if (product?.courseAccessGranted) {
        await Course.findByIdAndUpdate(product.courseAccessGranted, { $addToSet: { enrolledStudents: ledgerEntry.userId } });
        await User.findByIdAndUpdate(ledgerEntry.userId, { $addToSet: { enrolledCourses: product.courseAccessGranted } });
      }
    }
  }
  res.json({ received: true });
}

async function myPurchases(req, res, next) {
  try {
    const purchases = await PurchaseLedger.find({ userId: req.user.sub }).populate('productId');
    res.json({ purchases });
  } catch (err) { next(err); }
}

module.exports = { checkoutSession, handleWebhook, myPurchases };
