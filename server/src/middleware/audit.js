const AuditLog = require('../models/AuditLog');

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Not audited: session plumbing, Stripe's own calls, and auth (logged by authController with the outcome).
const SKIP = [/^\/api\/auth\//, /^\/api\/payments\/webhook/];
const SECRET_KEY = /pass(word)?|secret|token|hash|cookie|authorization|cvc|card/i;
const OBJECT_ID = /^[a-f0-9]{24}$/i;

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

/** Copy of the body that is small and never contains secrets. */
function summarize(value, depth = 0) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > 200 ? `${value.slice(0, 200)}…` : value;
  if (depth >= 3) return '[…]';
  if (Array.isArray(value)) {
    const out = value.slice(0, 20).map((v) => summarize(v, depth + 1));
    if (value.length > 20) out.push(`… ${value.length - 20} more`);
    return out;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 40)) {
      out[k] = SECRET_KEY.test(k) ? '[redacted]' : summarize(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

/** /api/academic/departments/<id>/archive -> { resource: 'academic/departments', resourceId: '<id>', verb: 'archive' } */
function describePath(originalUrl) {
  const parts = originalUrl.split('?')[0].replace(/^\/api\//, '').split('/').filter(Boolean);
  const idIndex = parts.findIndex((p) => OBJECT_ID.test(p));
  if (idIndex === -1) return { resource: parts.join('/'), resourceId: '', verb: '' };
  return {
    resource: parts.slice(0, idIndex).join('/'),
    resourceId: parts[idIndex],
    verb: parts.slice(idIndex + 1).filter((p) => !OBJECT_ID.test(p)).join('/'),
  };
}

function actionFor(method, verb) {
  if (verb) return verb;
  if (method === 'POST') return 'create';
  if (method === 'DELETE') return 'delete';
  return 'update';
}

/** First _id found in a JSON response such as { item: { _id } } or { user: { _id } } (the id of what was created). */
function createdId(body) {
  if (!body || typeof body !== 'object') return '';
  if (body._id) return String(body._id);
  for (const v of Object.values(body)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && v._id) return String(v._id);
  }
  return '';
}

function actorFields(req) {
  const u = req.authUser || {};
  return {
    actorId: req.user?.sub || null,
    actorName: u.name || '',
    actorEmail: u.email || '',
    actorRole: req.user?.role || u.role || '',
    actorAdminType: u.adminType || '',
  };
}

async function writeAuditLog(entry) {
  try {
    await AuditLog.create(entry);
  } catch (err) {
    console.error('audit log write failed:', err.message);
  }
}

/**
 * Records every authenticated create / update / delete request after the response is sent.
 * Mounted once in app.js before the routes; req.user is set later by requireAuth, so it is read at 'finish'.
 */
function auditTrail(req, res, next) {
  if (!MUTATING.has(req.method) || SKIP.some((re) => re.test(req.originalUrl))) return next();

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    res.locals.auditResponse = body;
    return originalJson(body);
  };

  res.on('finish', () => {
    if (!req.user?.sub) return; // unauthenticated requests are rejected before doing anything
    const { resource, resourceId, verb } = describePath(req.originalUrl);
    const ok = res.statusCode < 400;
    writeAuditLog({
      ...actorFields(req),
      action: actionFor(req.method, verb),
      method: req.method,
      path: req.originalUrl.split('?')[0].slice(0, 300),
      resource,
      resourceId: resourceId || (ok ? createdId(res.locals.auditResponse) : ''),
      statusCode: res.statusCode,
      success: ok,
      ip: clientIp(req),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      changes: req.is('multipart/form-data') ? { upload: true } : summarize(req.body),
    });
  });
  next();
}

module.exports = { auditTrail, writeAuditLog, clientIp, summarize, describePath };
