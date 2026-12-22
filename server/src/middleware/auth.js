const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Verifies an ACCESS token (refresh tokens are rejected even though they share the secret).
function verifyAccessToken(token) {
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  if (payload.type !== 'access') throw new Error('not an access token');
  return payload;
}

const AUTH_USER_FIELDS = 'name email role adminType subAdminOffice permissions departmentId status mustChangePassword';

// While a password change is pending, only these endpoints work.
const PASSWORD_CHANGE_ALLOWED = [/^\/api\/auth\/(me|change-password|logout)$/];

/**
 * Checks the token, then the account itself: a deactivated account, or one whose role changed since the token
 * was issued, is rejected at once (not only when the 15-minute token expires). Sets req.user (token payload)
 * and req.authUser (fresh account fields used by requirePermission and the audit log).
 */
async function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Missing token' });
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  try {
    const user = await User.findById(payload.sub).select(AUTH_USER_FIELDS).lean();
    if (!user || user.role !== payload.role) {
      return res.status(401).json({ error: 'Session is no longer valid — please log in again', code: 'SESSION_INVALID' });
    }
    if (user.status && user.status !== 'Active') {
      return res.status(401).json({ error: `Account is ${user.status.toLowerCase()}`, code: 'ACCOUNT_INACTIVE' });
    }
    req.user = payload;
    req.authUser = user;
    const path = req.originalUrl.split('?')[0];
    if (user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.some((re) => re.test(path))) {
      return res.status(403).json({ error: 'Please choose a new password first', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = requireAuth;
module.exports.verifyAccessToken = verifyAccessToken;
module.exports.AUTH_USER_FIELDS = AUTH_USER_FIELDS;
