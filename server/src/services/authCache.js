/**
 * Short-lived cache of the account fields requireAuth checks on every request (status, role, permissions...).
 * The database is ~75 ms away, and a page sends 10–25 requests, so reading the account once per request added up.
 *
 * Safety: an entry lives at most TTL_MS. Every write to a User through Mongoose in this server clears the whole cache
 * (models/User.js hooks), so a deactivation, role or permission change applies to the very next request. A lookup that
 * began before a write is not stored (generation check), so it cannot put old data back.
 * Writes from another process (a script) are picked up within TTL_MS.
 */
const TTL_MS = 5000;
const MAX_ENTRIES = 5000;
const entries = new Map(); // userId -> { user, at }
let generation = 0;

function get(userId) {
  const hit = entries.get(String(userId));
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) { entries.delete(String(userId)); return null; }
  return hit.user;
}

/** Loads the account with `load()` unless a fresh entry exists. */
async function lookup(userId, load) {
  const cached = get(userId);
  if (cached) return cached;
  const startedAt = generation;
  const user = await load();
  if (user && startedAt === generation) {
    if (entries.size >= MAX_ENTRIES) entries.clear();
    entries.set(String(userId), { user, at: Date.now() });
  }
  return user;
}

function clear() {
  generation += 1;
  entries.clear();
}

module.exports = { lookup, clear, TTL_MS };
