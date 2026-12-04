const Stripe = require('stripe');

function getStripe() {
  return Stripe(process.env.STRIPE_SECRET_KEY);
}

// A real-looking Stripe secret key (not empty, not the .env.example placeholder).
function stripeConfigured() {
  const key = process.env.STRIPE_SECRET_KEY || '';
  return /^sk_(test|live)_/.test(key) && !/placeholder/i.test(key);
}

// Demo payments: only when Stripe isn't configured AND we're not in production. Never enabled in production.
function demoPaymentsEnabled() {
  return !stripeConfigured() && process.env.NODE_ENV !== 'production';
}

async function createCheckoutSession(user, product) {
  const stripe = getStripe();
  const PurchaseLedger = require('../models/PurchaseLedger');

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    line_items: [{
      price_data: {
        currency: product.currency,
        product_data: { name: product.title },
        unit_amount: product.priceCents,
      },
      quantity: 1,
    }],
    success_url: `${process.env.CLIENT_URL}/marketplace/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.CLIENT_URL}/marketplace/cancelled`,
    metadata: { userId: user._id.toString(), productId: product._id.toString() },
  });

  await PurchaseLedger.create({
    userId: user._id,
    productId: product._id,
    stripeCheckoutSessionId: session.id,
    amountPaidCents: product.priceCents,
    status: 'pending',
  });

  return session.url;
}

module.exports = { getStripe, createCheckoutSession, stripeConfigured, demoPaymentsEnabled };
