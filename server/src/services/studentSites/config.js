/**
 * AI Site Studio settings, read from the environment on every call so a change takes effect on the next request
 * (after the server reloads its .env). The studio and its AI are on unless set to false; a site is still public only after
 * an administrator approved it. Automatic approval stays off unless set to true.
 */
const flag = (name) => String(process.env[name] || '').trim().toLowerCase() === 'true';
const on = (name) => String(process.env[name] || '').trim().toLowerCase() !== 'false';
const int = (name, fallback, min, max) => {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
};

const LIMITS = Object.freeze({
  promptChars: 2000,
  htmlBytes: 80 * 1024,
  cssBytes: 40 * 1024,
  jsBytes: 30 * 1024,
  maxPages: 6, // pages besides the home page; each page's html has the htmlBytes limit
});

/** A page's address part: /org/<site>/<page>. */
const PAGE_SLUG = /^[a-z][a-z0-9-]{1,29}$/;
const RESERVED_PAGE_SLUGS = new Set(['index', 'home', 'api', 'admin', 'assets', 'static', 'org', 'studio', 'login']);

function sitesEnabled() {
  return on('STUDENT_SITES_ENABLED');
}

function sitesAiEnabled() {
  return sitesEnabled() && on('STUDENT_SITES_AI_ENABLED');
}

/** Per-student caps on AI edits (failed attempts count too: they still cost an AI call). */
function aiEditLimits() {
  return {
    perHour: int('STUDENT_SITES_AI_EDITS_PER_HOUR', 10, 1, 1000),
    perDay: int('STUDENT_SITES_AI_EDITS_PER_DAY', 30, 1, 10000),
  };
}

/** Seconds allowed for each AI call (the agent is retried at most once). */
function aiTimeoutSeconds() {
  return int('STUDENT_SITES_AI_TIMEOUT_SECONDS', 25, 5, 30);
}

/**
 * Local testing only: "Submit" publishes at once, without an administrator. Never in production (NODE_ENV), where
 * every version still needs an admin's approval.
 */
function autoApprove() {
  return sitesEnabled() && flag('STUDENT_SITES_AUTO_APPROVE') && process.env.NODE_ENV !== 'production';
}

/** Contact form messages a site accepts per day (a flood guard on top of the per-visitor rate limit). */
function contactMessagesPerDay() {
  return int('STUDENT_SITES_CONTACT_PER_DAY', 50, 1, 1000);
}

/** Lower-case base domain for subdomain hosting (org.<slug>.<base> and <slug>.org.<base>), or '' when off. */
function baseDomain() {
  return String(process.env.STUDENT_SITES_BASE_DOMAIN || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
}

module.exports = {
  LIMITS, PAGE_SLUG, RESERVED_PAGE_SLUGS, sitesEnabled, sitesAiEnabled, aiEditLimits, aiTimeoutSeconds, baseDomain,
  autoApprove, contactMessagesPerDay,
};
