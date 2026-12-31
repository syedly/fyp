/**
 * Per-user cache of a few heavy, read-only GET responses (dashboards, my timetable, standing, calendar).
 *
 * Why: the database (MongoDB Atlas) is far away and slows down sharply when many queries run at once (20 parallel
 * pings take ~2 s). One dashboard needs ~35 queries, so opening a page again within seconds repeated all of them.
 *
 * Never stale within this server:
 *  - any create / update / delete request (POST, PUT, PATCH, DELETE) clears the whole cache when it finishes;
 *  - any write made through Mongoose (also from sockets or background jobs) clears it too (global plugin below);
 *  - a response that started before a clear is not stored (generation check).
 * Writes from another process (a script) show within TTL. Entries are per user and per URL.
 */
const mongoose = require('mongoose');

const DEFAULT_TTL_MS = 60000;
const MAX_ENTRIES = 3000;
const store = new Map(); // `${userId}|${url}` -> { at, gen, body }
let generation = 0;

function clear() {
  generation += 1;
  store.clear();
}

/** Route middleware (after requireAuth): serves a fresh cached copy, or stores the 200 response it is about to send. */
function cacheGet(ttlMs = DEFAULT_TTL_MS) {
  return (req, res, next) => {
    const userId = req.user?.sub;
    if (req.method !== 'GET' || !userId) return next();
    const key = `${userId}|${req.originalUrl}`;
    const hit = store.get(key);
    if (hit && hit.gen === generation && Date.now() - hit.at < ttlMs) {
      res.set('X-Cache', 'HIT');
      return res.json(hit.body);
    }
    const startedAt = generation;
    const send = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 200 && startedAt === generation) {
        if (store.size >= MAX_ENTRIES) store.clear();
        store.set(key, { at: Date.now(), gen: startedAt, body });
      }
      res.set('X-Cache', 'MISS');
      return send(body);
    };
    return next();
  };
}

// Signing in, refreshing the session and signing out change only session data, which no cached response shows.
const SESSION_ROUTES = new Set(['/api/auth/login', '/api/auth/refresh', '/api/auth/logout']);

/** App middleware: a request that may change data clears the cache once it has finished. */
function clearOnWrite(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !SESSION_ROUTES.has(req.path)) res.on('finish', clear);
  next();
}

// Every Mongoose write anywhere in this process (sockets, background jobs too) clears the cache. Registered before the
// models are compiled (app.js requires this file first). Not for the audit log, nor for a saved account whose only
// change is its session fields (every page load refreshes the session).
const IGNORED_MODELS = new Set(['AuditLog']);
const SESSION_FIELDS = new Set(['refreshTokenHash', 'previousRefreshHash', 'refreshIssuedAt', 'endedSessions', 'lastLoginAt', 'updatedAt']);
const QUERY_WRITES = ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'];
mongoose.plugin((schema) => {
  schema.pre('save', function markSessionOnly() {
    if (this.$isSubdocument) return; // the parent document decides
    this.$locals.sessionOnlySave = !this.isNew && this.modifiedPaths().every((p) => SESSION_FIELDS.has(p));
  });
  schema.post('save', function clearAfterSave() {
    if (this.$isSubdocument || IGNORED_MODELS.has(this.constructor?.modelName) || this.$locals?.sessionOnlySave) return;
    clear();
  });
  for (const op of QUERY_WRITES) {
    schema.post(op, { document: false, query: true }, function clearAfterQuery() {
      if (!IGNORED_MODELS.has(this.model?.modelName)) clear();
    });
  }
  schema.post('deleteOne', { document: true, query: false }, function clearAfterDocDelete() {
    if (!this.$isSubdocument) clear();
  });
  schema.post('insertMany', function clearAfterInsert() {
    if (!IGNORED_MODELS.has(this.modelName)) clear();
  });
});
const bulkWrite = mongoose.Model.bulkWrite;
mongoose.Model.bulkWrite = async function bulkWriteAndClear(...args) {
  try { return await bulkWrite.apply(this, args); } finally { clear(); }
};

module.exports = { cacheGet, clearOnWrite, clear, DEFAULT_TTL_MS };
