const rateLimit = require('express-rate-limit');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20, // raised only by the verify suite (many logins from one IP)
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { error: 'AI generation rate limit reached, please try again in an hour' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Public admission form (no sign-in): a few applications per IP per hour.
const admissionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.ADMISSION_RATE_LIMIT_MAX) || 10,
  message: { error: 'Too many applications from this network, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Admission email codes (send + check), per network. The controller also limits each email address.
const emailCodeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.EMAIL_CODE_RATE_LIMIT_MAX) || 30,
  message: { error: 'Too many verification requests from this network, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = { authLimiter, aiLimiter, admissionLimiter, emailCodeLimiter };
