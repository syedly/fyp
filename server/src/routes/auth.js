const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { authLimiter, loginLimiter, passwordLimiter } = require('../middleware/rateLimiter');
const { validate, body, text, oneOf } = require('../middleware/validate');
const { config, register, login, refresh, logout, me, changePassword } = require('../controllers/authController');

// isEmail also rejects objects such as { "$gt": "" }, so these values can never act as query operators.
const email = () => body('email').isString().withMessage('is required').bail().trim().toLowerCase()
  .isEmail().withMessage('must be a valid email').isLength({ max: 254 }).withMessage('is too long');
// Shape only; the password policy (System Settings) is checked in the controller.
const newPassword = (field) => body(field).isString().withMessage('is required').bail()
  .isLength({ min: 1, max: 128 }).withMessage('must be 1–128 characters');

router.get('/config', config);
router.post('/register', authLimiter, validate(
  text('name', { max: 100 }),
  email(),
  newPassword('password'),
  oneOf('role', ['Student', 'Teacher']),
), register);
// Sign in with the university email or the student registration number (e.g. FU-2026-BSCS-0001).
// Either way the value is a plain string, so it can never act as a query operator.
const loginId = () => body('email').isString().withMessage('is required').bail().trim()
  .isLength({ min: 3, max: 254 }).withMessage('is required')
  .custom((v) => (v.includes('@') ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) : /^[A-Za-z0-9-]{3,40}$/.test(v)))
  .withMessage('must be a university email or student ID');
router.post('/login', ...loginLimiter, validate(
  loginId(),
  body('remember').optional().isBoolean().withMessage('must be true or false'),
  body('password').isString().withMessage('is required').bail().isLength({ min: 1, max: 128 }).withMessage('is required'),
), login);
router.post('/refresh', refresh);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, me);
router.post('/change-password', requireAuth, passwordLimiter, validate(
  body('currentPassword').isString().withMessage('is required').bail().isLength({ min: 1, max: 128 }).withMessage('is required'),
  newPassword('newPassword'),
), changePassword);

module.exports = router;
