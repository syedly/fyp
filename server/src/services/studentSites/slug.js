/**
 * Site slugs: the <slug> of /org/<slug> (and of org.<slug>.<base domain> later). Lower-case letters, digits and
 * single hyphens, 3–40 characters, starting with a letter, never a reserved word.
 */
const RESERVED = new Set([
  'admin', 'administrator', 'api', 'app', 'apps', 'assets', 'auth', 'billing', 'blog', 'blogs', 'cdn', 'dashboard',
  'dev', 'docs', 'download', 'downloads', 'edupulse', 'feham', 'files', 'ftp', 'help', 'home', 'imap', 'info', 'login',
  'logout', 'mail', 'media', 'mx', 'news', 'ns1', 'ns2', 'official', 'org', 'pop', 'portal', 'preview', 'register',
  'root', 'security', 'settings', 'signin', 'signup', 'site', 'sites', 'smtp', 'staff', 'staging', 'static', 'status',
  'student', 'students', 'studio', 'support', 'system', 'teacher', 'teachers', 'test', 'university', 'uploads', 'user',
  'users', 'webmail', 'www', 'univertree',
]);

const SLUG_RE = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,39}$/;

/** null when the slug is acceptable, otherwise the reason (for the student). */
function slugProblem(slug) {
  if (typeof slug !== 'string' || !slug) return 'Choose an address for your site.';
  if (slug.length < 3 || slug.length > 40) return 'The address must be 3–40 characters long.';
  if (!SLUG_RE.test(slug)) {
    return 'Use lower-case letters, numbers and single hyphens only, starting with a letter (for example "ayesha-khan").';
  }
  if (RESERVED.has(slug) || [...RESERVED].some((word) => slug === `${word}s`)) return 'That address is reserved. Choose another one.';
  return null;
}

/** "Ayesha Khan" -> "ayesha-khan" (a valid slug base, or "student" when nothing usable is left). */
function slugBase(name) {
  const base = String(name || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .replace(/^[0-9-]+/, '')
    .slice(0, 32).replace(/-+$/, '');
  return base.length >= 3 && !slugProblem(base) ? base : `student-${base || 'site'}`.slice(0, 32).replace(/-+$/, '');
}

/** A free slug for a new site: the base, then base-2, base-3, … (exists(slug) -> Promise<boolean>). */
async function suggestSlug(name, exists) {
  const base = slugBase(name);
  for (let n = 1; n < 1000; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!slugProblem(candidate) && !(await exists(candidate))) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

module.exports = { RESERVED, slugProblem, slugBase, suggestSlug };
