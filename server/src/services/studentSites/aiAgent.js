/**
 * The AI site agent harness (server side). The model runs in the AI engine (POST /sites/generate), which has no
 * tools: it can only return text. Here every reply is held to a strict schema (exactly html, css, js and
 * ai_summary, within the size limits), then sanitized; a reply that fails either is retried ONCE with the exact
 * problem, and a second failure aborts without touching the student's draft. Each call has a hard time limit.
 */
const axios = require('axios');
const { z } = require('zod');
const { AI_ENGINE_URL, toAiError } = require('../aiEngineClient');
const { aiToken } = require('../aiPolicy');
const { LIMITS, PAGE_SLUG, RESERVED_PAGE_SLUGS, aiTimeoutSeconds } = require('./config');
const { sanitizeBundle } = require('./sanitizer');

const bytes = (text) => Buffer.byteLength(text, 'utf8');
const kb = (n) => `${Math.round(n / 1024)} KB`;

/** Exactly these four keys, nothing else. */
const BundleSchema = z.object({
  html: z.string()
    .refine((s) => s.trim().length > 0, 'html must not be empty')
    .refine((s) => bytes(s) <= LIMITS.htmlBytes, `html must be at most ${kb(LIMITS.htmlBytes)}`),
  css: z.string().refine((s) => bytes(s) <= LIMITS.cssBytes, `css must be at most ${kb(LIMITS.cssBytes)}`),
  js: z.string().refine((s) => bytes(s) <= LIMITS.jsBytes, `js must be at most ${kb(LIMITS.jsBytes)}`),
  // The site's other pages (/org/<slug>/<page>), complete each time; [] when there is only the home page.
  pages: z.array(z.object({
    slug: z.string()
      .regex(PAGE_SLUG, 'page slugs are lower-case letters, digits and hyphens, starting with a letter')
      .refine((slug) => !RESERVED_PAGE_SLUGS.has(slug), 'that page slug is reserved'),
    title: z.string().trim().min(1, 'page title must not be empty').max(80, 'page title must be at most 80 characters'),
    html: z.string()
      .refine((s) => s.trim().length > 0, 'page html must not be empty')
      .refine((s) => bytes(s) <= LIMITS.htmlBytes, `each page's html must be at most ${kb(LIMITS.htmlBytes)}`),
  }).strict())
    .max(LIMITS.maxPages, `at most ${LIMITS.maxPages} extra pages`)
    .refine((pages) => new Set(pages.map((p) => p.slug)).size === pages.length, 'each page needs its own slug')
    .default([]),
  ai_summary: z.string().trim().min(1, 'ai_summary must not be empty').max(500, 'ai_summary must be at most 500 characters'),
}).strict();

function zodProblem(error) {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'reply'}: ${issue.message}`)
    .join('; ')
    .slice(0, 1000);
}

function harnessError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * One call to the AI engine. Returns { bundle, model } or { invalid } when the engine itself rejected the model's
 * reply as unusable (so the harness may retry). Other failures (timeout, busy, engine down) throw.
 */
async function callEngine(user, payload) {
  try {
    const response = await axios.post(`${AI_ENGINE_URL}/sites/generate`, payload, {
      headers: { Authorization: `Bearer ${aiToken(user, 'sites', 2)}` },
      // The engine enforces the per-call limit itself; this is the outer bound.
      timeout: (aiTimeoutSeconds() + 5) * 1000,
    });
    const data = response.data || {};
    return { bundle: data.bundle, model: typeof data.model === 'string' ? data.model : null };
  } catch (err) {
    const detail = err.response?.data?.detail;
    if (err.response?.status === 422 && detail?.code === 'AI_SITE_INVALID_OUTPUT') {
      return { invalid: String(detail.error || 'The reply did not match the required format.').slice(0, 1000) };
    }
    throw toAiError(err);
  }
}

/**
 * Runs one student instruction through the harness. `current` is the draft bundle {html, css, js}; `manifest` the
 * verified data. Returns { bundle, flags, summary, model, attempts }. Throws (draft untouched) on failure.
 */
async function runAiEdit({ user, prompt, current, manifest, onProgress = () => {} }) {
  let previousError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    onProgress({ stage: 'designing', attempt, message: attempt === 1 ? 'Designing your changes…' : 'Trying again with the fix…' });
    const reply = await callEngine(user, {
      prompt,
      current: {
        html: current.html || '',
        css: current.css || '',
        js: current.js || '',
        pages: (current.pages || []).map(({ slug, title, html }) => ({ slug, title, html })),
      },
      manifest,
      previous_error: previousError,
      timeout_seconds: aiTimeoutSeconds(),
    });
    const retry = (problem) => {
      previousError = problem;
      if (attempt === 1) onProgress({ stage: 'retrying', attempt, message: 'The first draft did not pass the checks, so the AI is fixing it…', detail: problem });
    };
    if (reply.invalid) {
      retry(reply.invalid);
      continue;
    }
    onProgress({ stage: 'checking', attempt, message: 'Checking the new version for safety…' });
    const parsed = BundleSchema.safeParse(reply.bundle);
    if (!parsed.success) {
      retry(`Your reply did not match the required format: ${zodProblem(parsed.error)}`);
      continue;
    }
    const clean = sanitizeBundle(parsed.data);
    if (clean.blocked) {
      const blocked = clean.flags.filter((flag) => flag.severity === 'blocked').map((flag) => flag.detail).join(' ');
      retry(`Your JavaScript used features that are not allowed on student sites: ${blocked} Remove them.`);
      continue;
    }
    return {
      bundle: { html: clean.html, css: clean.css, js: clean.js, pages: clean.pages },
      flags: clean.flags,
      summary: parsed.data.ai_summary.trim(),
      model: reply.model,
      attempts: attempt,
    };
  }
  throw harnessError(
    422,
    'The AI could not produce a valid, safe version of your site for that request. Nothing was changed: try rephrasing it.',
    'AI_SITE_INVALID',
  );
}

module.exports = { runAiEdit, BundleSchema };
