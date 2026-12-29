const crypto = require('crypto');
const { isIP } = require('net');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

/**
 * The website calls the API through its own host (client/vercel.railway.json sends /api/* on to this server), so the normal
 * proxy header names that host's machine and not the visitor: everyone would share one login limit. The website's host
 * puts the visitor in x-vercel-forwarded-for, but anyone calling this server directly could write that header too.
 * It is used only when the request also carries PROXY_SECRET, which only the website's host knows.
 * Without PROXY_SECRET (local) nothing changes.
 */
function visitorIp(req, res, next) {
  const secret = process.env.PROXY_SECRET || '';
  const sent = req.headers['x-feham-proxy'];
  delete req.headers['x-feham-proxy']; // never reaches a log or a handler
  if (secret.length >= 32 && typeof sent === 'string' && crypto.timingSafeEqual(digest(sent), digest(secret))) {
    const visitor = String(req.headers['x-vercel-forwarded-for'] || '').split(',')[0].trim();
    if (isIP(visitor)) Object.defineProperty(req, 'ip', { value: visitor, configurable: true });
  }
  next();
}

module.exports = { visitorIp };
