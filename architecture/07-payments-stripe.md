# 07 — Payments (Stripe, Test Mode)

This is built against the **real** Stripe SDK and **real** webhook signature verification, in Stripe **test mode**. Placeholder keys are used during scaffolding; the project owner will supply real Stripe test keys later, at which point this should work with zero code changes — only the `.env` values change.

## Checkout flow, step by step

1. **Initiate.** Client calls `POST /payments/checkout-session` with `{ productId }`.
2. **Server creates a Stripe Checkout Session:**

```js
// server/src/services/stripe.js
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

async function createCheckoutSession(user, product) {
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

  // Create a 'pending' ledger row up front, keyed by the Stripe session id
  await PurchaseLedger.create({
    userId: user._id,
    productId: product._id,
    stripeCheckoutSessionId: session.id,
    amountPaidCents: product.priceCents,
    status: 'pending',
  });

  return session.url;
}
```

3. **Redirect.** Client redirects the browser to the returned `checkoutUrl` (Stripe-hosted checkout page).
4. **Stripe processes payment** on its own hosted page — EduPulse never touches raw card data.
5. **Webhook fires.** Stripe calls `POST /payments/webhook` with a signed event, regardless of whether the user's browser successfully returns to `success_url` (this is the part beginners get wrong — never grant access purely from the client landing on the success page, since that page load can be spoofed or interrupted; the webhook is the source of truth).

## Webhook handler

```js
// routes/payments.js
// IMPORTANT: this route needs the raw request body, not JSON-parsed —
// register it with express.raw({ type: 'application/json' }) BEFORE the
// global express.json() middleware applies to other routes.

router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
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

    // Idempotency: only act if this ledger row is still 'pending'.
    // If the webhook is retried/replayed by Stripe, this prevents double-granting access.
    const ledgerEntry = await PurchaseLedger.findOneAndUpdate(
      { stripeCheckoutSessionId: session.id, status: 'pending' },
      { status: 'completed', stripePaymentIntentId: session.payment_intent },
      { new: true }
    );

    if (ledgerEntry) {
      const product = await Product.findById(ledgerEntry.productId);
      await User.findByIdAndUpdate(ledgerEntry.userId, {
        $addToSet: { purchasedBooks: ledgerEntry.productId },
      });
      // If the product grants course access rather than just a book/guide:
      if (product.courseAccessGranted) {
        await Course.findByIdAndUpdate(product.courseAccessGranted, {
          $addToSet: { enrolledStudents: ledgerEntry.userId },
        });
        await User.findByIdAndUpdate(ledgerEntry.userId, {
          $addToSet: { enrolledCourses: product.courseAccessGranted },
        });
      }
    }
  }

  res.json({ received: true });
});
```

## Why the webhook, not the success redirect, grants access

The `success_url` redirect happens in the *user's browser* and can fail silently (closed tab, network drop, browser back button) even after payment genuinely succeeded — or in theory be hit directly without ever paying. The webhook comes from Stripe's servers directly to yours, is cryptographically signed (verified via `stripe.webhooks.constructEvent`), and is the only event you should trust to mutate `purchasedBooks` or grant course access. The success page in the client should just show a "processing, refreshing shortly" state and poll `GET /payments/my-purchases` until the ledger entry shows `status: 'completed'`.

## Local testing without live keys yet

Use the Stripe CLI (`stripe listen --forward-to localhost:5000/api/payments/webhook`) once real test keys are added — it forwards real webhook events to your local server during development and gives you a local webhook signing secret to use for `STRIPE_WEBHOOK_SECRET`. Until keys are supplied, this route can be scaffolded and unit-tested by manually constructing a fake signed event in a test file using `stripe.webhooks.generateTestHeaderString`, so the handler logic is fully exercised before any real key exists.
