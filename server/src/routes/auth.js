const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const { register, login, refresh, logout, me } = require('../controllers/authController');

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/refresh', refresh);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, me);

module.exports = router;
