const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const AUTH_MAX = Number(process.env.AUTH_RATE_LIMIT_MAX) || 20; // raised only by the verify suite (many logins from one IP)
const NETWORK_MAX = Math.max(Number(process.env.AUTH_NETWORK_RATE_LIMIT_MAX) || 200, AUTH_MAX);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: AUTH_MAX,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Login: only failed attempts count, so a whole campus behind one IP address can sign in at the same time.
 * One account may be tried AUTH_MAX times from a network; a network may fail NETWORK_MAX times over all accounts
 * (somebody trying many accounts).
 */
const failedLogins = (max, keyGenerator) => rateLimit({
  windowMs: 15 * 60 * 1000,
  max,
  keyGenerator,
  skipSuccessfulRequests: true,
  message: { error: 'Too many failed login attempts. Please wait 15 minutes and try again.', code: 'TOO_MANY_LOGINS' },
  standardHeaders: true,
  legacyHeaders: false,
});
const loginName = (req) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '');
const loginLimiter = [
  failedLogins(NETWORK_MAX, (req) => ipKeyGenerator(req.ip)),
  failedLogins(AUTH_MAX, (req) => `${ipKeyGenerator(req.ip)}|${loginName(req)}`),
];

/** Change password (after requireAuth): wrong tries count per account. On the first day every student changes theirs. */
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: AUTH_MAX,
  keyGenerator: (req) => String(req.user.sub),
  skipSuccessfulRequests: true,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

/** AI generation: per account, not per network (after requireAuth). */
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => String(req.user.sub),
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

// Emails an office writes to applicants, per account (after requireAuth): the free email plan allows 300 a day for everybody.
const officeEmailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  keyGenerator: (req) => String(req.user.sub),
  message: { error: 'Too many emails in one hour, please try again later', code: 'TOO_MANY_EMAILS' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Profile photos, per account (after requireAuth). An office may add the photos of a whole class in one go.
const photoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: (req) => (req.user.role === 'Admin' ? 600 : 20),
  keyGenerator: (req) => String(req.user.sub),
  message: { error: 'Too many photo changes, please try again in an hour', code: 'TOO_MANY_PHOTOS' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Calendar links, read without a login. Per student: Google and Outlook read many students' links from one address.
const feedLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 120,
  keyGenerator: (req) => `feed:${req.params.id}`,
  message: { error: 'This calendar is read too often, please try again later', code: 'RATE_LIMITED' },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = { officeEmailLimiter, feedLimiter, photoLimiter, authLimiter, loginLimiter, passwordLimiter, aiLimiter, admissionLimiter, emailCodeLimiter };
