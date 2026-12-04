const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, body } = require('../middleware/validate');
const { checkoutSession, handleWebhook, myPurchases } = require('../controllers/paymentController');

// Webhook uses the raw body (registered in app.js before express.json()) and is verified by its Stripe signature.
router.post('/webhook', handleWebhook);
router.post('/checkout-session', requireAuth, validate(body('productId').isMongoId().withMessage('must be a valid id')), checkoutSession);
router.get('/my-purchases', requireAuth, myPurchases);

module.exports = router;
