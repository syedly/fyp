const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, body, param } = require('../middleware/validate');
const {
  checkoutSession, handleWebhook, myPurchases, requireDemoMode, getDemoSession, completeDemoSession,
} = require('../controllers/paymentController');

const demoSessionId = param('sessionId').matches(/^demo_[0-9a-f]{32}$/).withMessage('must be a demo checkout id');

// Webhook uses the raw body (registered in app.js before express.json()) and is verified by its Stripe signature.
router.post('/webhook', handleWebhook);
router.post('/checkout-session', requireAuth, validate(body('productId').isMongoId().withMessage('must be a valid id')), checkoutSession);
router.get('/my-purchases', requireAuth, myPurchases);
// Demo payments: development only (404 when Stripe is configured or NODE_ENV=production).
router.get('/demo/:sessionId', requireDemoMode, requireAuth, validate(demoSessionId), getDemoSession);
router.post('/demo/:sessionId/complete', requireDemoMode, requireAuth, validate(demoSessionId), completeDemoSession);

module.exports = router;
