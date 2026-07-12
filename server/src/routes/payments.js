const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { checkoutSession, handleWebhook, myPurchases } = require('../controllers/paymentController');

// Webhook uses raw body — registered in app.js before express.json()
router.post('/webhook', handleWebhook);
router.post('/checkout-session', requireAuth, checkoutSession);
router.get('/my-purchases', requireAuth, myPurchases);

module.exports = router;
