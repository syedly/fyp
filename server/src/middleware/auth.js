const jwt = require('jsonwebtoken');

// Verifies an ACCESS token (refresh tokens are rejected even though they share the secret).
function verifyAccessToken(token) {
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  if (payload.type !== 'access') throw new Error('not an access token');
  return payload;
}

function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Missing token' });
  try {
    req.user = verifyAccessToken(token);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = requireAuth;
module.exports.verifyAccessToken = verifyAccessToken;
