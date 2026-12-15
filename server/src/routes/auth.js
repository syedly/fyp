const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const { validate, body, text, oneOf } = require('../middleware/validate');
const { config, register, login, refresh, logout, me, changePassword } = require('../controllers/authController');

// isEmail also rejects objects such as { "$gt": "" }, so these values can never act as query operators.
const email = () => body('email').isString().withMessage('is required').bail().trim().toLowerCase()
  .isEmail().withMessage('must be a valid email').isLength({ max: 254 }).withMessage('is too long');
const newPassword = (field) => body(field).isString().withMessage('is required').bail()
  .isLength({ min: 8, max: 128 }).withMessage('must be 8–128 characters')
  .matches(/^(?=.*[a-zA-Z])(?=.*\d)/).withMessage('must contain a letter and a number');

router.get('/config', config);
router.post('/register', authLimiter, validate(
  text('name', { max: 100 }),
  email(),
  newPassword('password'),
  oneOf('role', ['Student', 'Teacher']),
), register);
router.post('/login', authLimiter, validate(
  email(),
  body('password').isString().withMessage('is required').bail().isLength({ min: 1, max: 128 }).withMessage('is required'),
), login);
router.post('/refresh', refresh);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, me);
router.post('/change-password', authLimiter, requireAuth, validate(
  body('currentPassword').isString().withMessage('is required').bail().isLength({ min: 1, max: 128 }).withMessage('is required'),
  newPassword('newPassword'),
), changePassword);

module.exports = router;
