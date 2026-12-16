const crypto = require('crypto');
const Product = require('../models/Product');
const PurchaseLedger = require('../models/PurchaseLedger');
const User = require('../models/User');
const { getStripe, createCheckoutSession, stripeConfigured, demoPaymentsEnabled } = require('../services/stripe');
const { fulfilPurchase } = require('../services/fulfilment');

async function checkoutSession(req, res, next) {
  try {
    const { productId } = req.body;
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const user = await User.findById(req.user.sub);

    if (demoPaymentsEnabled()) {
      // Same pending ledger row as Stripe, but the "checkout page" is our own demo page.
      const sessionId = `demo_${crypto.randomBytes(16).toString('hex')}`;
      await PurchaseLedger.create({
        userId: user._id,
        productId: product._id,
        stripeCheckoutSessionId: sessionId,
        amountPaidCents: product.priceCents,
        status: 'pending',
      });
      return res.json({ checkoutUrl: `${process.env.CLIENT_URL}/marketplace/demo-checkout/${sessionId}`, demo: true });
    }
    if (!stripeConfigured()) {
      return res.status(503).json({ error: 'Payments are not set up on this server.', code: 'PAYMENTS_NOT_CONFIGURED' });
    }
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

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      // Fee vouchers (Finance module) carry feeVoucherId; marketplace purchases don't.
      if (session.metadata?.feeVoucherId) await require('./financeController').handleFeeCheckout(session);
      else await fulfilPurchase(session.id, session.payment_intent);
    }
    res.json({ received: true });
  } catch (err) { next(err); }
}

async function myPurchases(req, res, next) {
  try {
    const purchases = await PurchaseLedger.find({ userId: req.user.sub }).sort({ createdAt: -1 }).populate('productId');
    res.json({ purchases });
  } catch (err) { next(err); }
}

// ----- Demo payments (development only; routes are 404 unless demoPaymentsEnabled()) -----

function requireDemoMode(req, res, next) {
  if (!demoPaymentsEnabled()) return res.status(404).json({ error: 'Not found' });
  next();
}

// The buyer's own pending/completed demo session; anyone else gets 403.
async function loadOwnSession(req, res) {
  const ledger = await PurchaseLedger.findOne({ stripeCheckoutSessionId: req.params.sessionId }).populate('productId', 'title type priceCents currency courseAccessGranted');
  if (!ledger) { res.status(404).json({ error: 'Checkout session not found' }); return null; }
  if (ledger.userId.toString() !== req.user.sub) { res.status(403).json({ error: 'This checkout belongs to another user' }); return null; }
  return ledger;
}

async function getDemoSession(req, res, next) {
  try {
    const ledger = await loadOwnSession(req, res);
    if (!ledger) return;
    res.json({
      session: {
        id: ledger.stripeCheckoutSessionId,
        status: ledger.status,
        amountCents: ledger.amountPaidCents,
        product: ledger.productId,
      },
    });
  } catch (err) { next(err); }
}

async function completeDemoSession(req, res, next) {
  try {
    const ledger = await loadOwnSession(req, res);
    if (!ledger) return;
    if (ledger.status === 'completed') return res.json({ success: true, status: 'completed', alreadyCompleted: true });
    if (ledger.status !== 'pending') return res.status(409).json({ error: `This checkout is ${ledger.status}` });
    const done = await fulfilPurchase(ledger.stripeCheckoutSessionId, null);
    res.json({ success: true, status: 'completed', alreadyCompleted: !done });
  } catch (err) { next(err); }
}

module.exports = { checkoutSession, handleWebhook, myPurchases, requireDemoMode, getDemoSession, completeDemoSession };
