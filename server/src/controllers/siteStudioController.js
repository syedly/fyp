/**
 * AI Site Studio, student side (owner only: every query is scoped to the signed-in student's own site).
 */
const mongoose = require('mongoose');
const StudentSite = require('../models/StudentSite');
const SiteVersion = require('../models/SiteVersion');
const SiteContactMessage = require('../models/SiteContactMessage');
const SiteModerationLog = require('../models/SiteModerationLog');
const { logAi } = require('../services/aiPolicy');
const { buildManifest } = require('../services/studentSites/manifest');
const { runAiEdit } = require('../services/studentSites/aiAgent');
const { slugProblem } = require('../services/studentSites/slug');
const { LIMITS, sitesAiEnabled, baseDomain, autoApprove } = require('../services/studentSites/config');
const svc = require('../services/studentSites/siteService');

async function studioState(site, studentId) {
  const [draft, published, submitted, versions, quota] = await Promise.all([
    svc.loadVersion(site, site.draftVersionId),
    svc.loadVersion(site, site.publishedVersionId),
    svc.loadVersion(site, site.submittedVersionId),
    svc.history(site),
    svc.aiEditQuota(studentId),
  ]);
  const base = baseDomain();
  return {
    site: svc.siteSummary(site),
    draft: svc.versionDetail(draft, site),
    published: published && String(published._id) !== String(draft?._id) ? svc.versionDetail(published, site) : null,
    submitted: submitted ? svc.versionSummary(submitted) : null,
    history: versions,
    config: {
      aiEnabled: sitesAiEnabled(),
      limits: {
        promptChars: LIMITS.promptChars, htmlBytes: LIMITS.htmlBytes, cssBytes: LIMITS.cssBytes, jsBytes: LIMITS.jsBytes, maxPages: LIMITS.maxPages,
      },
      quota,
      autoApprove: autoApprove(),
      messageCount: await SiteContactMessage.countDocuments({ siteId: site._id }),
      subdomainUrl: base ? `https://org.${site.slug}.${base}` : null,
    },
  };
}

async function ownSite(req) {
  return svc.getOrCreateSite(req.user.sub);
}

async function getStudio(req, res, next) {
  try {
    const site = await ownSite(req);
    res.json(await studioState(site, req.user.sub));
  } catch (err) { next(err); }
}

async function updateSlug(req, res, next) {
  try {
    const slug = String(req.body.slug || '').trim().toLowerCase();
    const problem = slugProblem(slug);
    if (problem) return res.status(400).json({ error: problem, code: 'INVALID_SLUG' });
    const site = await ownSite(req);
    if (site.slug !== slug) {
      if (await StudentSite.exists({ slug, _id: mongoose.trusted({ $ne: site._id }) })) {
        return res.status(409).json({ error: 'That address is already taken. Choose another one.', code: 'SLUG_TAKEN' });
      }
      site.slug = slug;
      try {
        await site.save();
      } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'That address is already taken. Choose another one.', code: 'SLUG_TAKEN' });
        throw err;
      }
    }
    res.json(await studioState(site, req.user.sub));
  } catch (err) { next(err); }
}

/**
 * POST /ai-edit: one instruction through the AI harness. With ?stream=1 the reply is a stream of server-sent events
 * ({ stage, message } as the work moves on, then { done, edit, state } or { error, code }); otherwise JSON
 * ({ ...state, edit }). Checks that fail before the AI runs answer with a normal HTTP error either way.
 */
async function aiEdit(req, res, next) {
  const stream = req.query.stream === '1';
  const send = (event) => {
    if (stream && !res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  try {
    if (!sitesAiEnabled()) {
      return res.status(503).json({ error: 'AI editing of student sites is turned off right now.', code: 'SITES_AI_DISABLED' });
    }
    const prompt = String(req.body.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'Describe the change you want.', code: 'VALIDATION_ERROR' });
    if (prompt.length > LIMITS.promptChars) {
      return res.status(400).json({ error: `Keep the request under ${LIMITS.promptChars} characters.`, code: 'PROMPT_TOO_LONG' });
    }
    const site = await ownSite(req);
    if (site.status === 'suspended') {
      return res.status(403).json({ error: 'Your site is suspended, so it cannot be edited. Contact the administration.', code: 'SITE_SUSPENDED' });
    }
    const quota = await svc.aiEditQuota(req.user.sub);
    if (quota.remaining <= 0) {
      const hourly = quota.usedHour >= quota.perHour;
      return res.status(429).json({
        error: hourly
          ? `You have used all ${quota.perHour} AI edits for this hour. Try again later.`
          : `You have used all ${quota.perDay} AI edits for today. Try again tomorrow.`,
        code: 'SITES_AI_RATE_LIMITED',
      });
    }

    if (stream) {
      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
    }
    send({ stage: 'reading', message: 'Reading your site and your verified LMS data…' });
    const current = await svc.loadVersion(site, site.draftVersionId);
    const manifest = await buildManifest(req.user.sub);
    const started = Date.now();
    let result;
    try {
      result = await runAiEdit({ user: req.authUser, prompt, current: current || {}, manifest, onProgress: send });
    } catch (err) {
      await logAi(req.authUser, 'sites', 'Site edit', { status: 'error', ms: Date.now() - started, error: String(err.message).slice(0, 300) });
      throw err;
    }
    send({ stage: 'saving', message: 'Saving the new version…' });
    const version = await svc.createVersion(site, {
      ...result.bundle,
      manifest,
      source: 'ai',
      promptUsed: prompt,
      aiSummary: result.summary,
      aiModel: result.model,
      securityFlags: result.flags,
      createdBy: req.user.sub,
    });
    await svc.setDraft(site, version._id);
    await logAi(req.authUser, 'sites', `Site edit (v${version.versionNumber}${result.attempts > 1 ? ', retried' : ''})`, {
      model: result.model, ms: Date.now() - started, refId: version._id,
    });
    const edit = {
      versionNumber: version.versionNumber,
      summary: result.summary,
      attempts: result.attempts,
      warnings: result.flags.filter((flag) => flag.severity !== 'removed').length,
      removed: result.flags.filter((flag) => flag.severity === 'removed').length,
    };
    const state = await studioState(site, req.user.sub);
    if (stream) {
      send({ done: true, edit, state });
      return res.end();
    }
    return res.json({ ...state, edit });
  } catch (err) {
    if (stream && res.headersSent) {
      // Our own errors carry a string code; anything else (a database error, a bug) is not shown as-is.
      const known = typeof err.code === 'string';
      if (!known) console.error('Site AI edit failed:', err);
      send({
        error: known ? err.message : 'The AI edit failed. Nothing was changed.',
        code: known ? err.code : 'AI_SITE_FAILED',
      });
      return res.end();
    }
    return next(err);
  }
}

async function syncLms(req, res, next) {
  try {
    const site = await ownSite(req);
    if (site.status === 'suspended') {
      return res.status(403).json({ error: 'Your site is suspended, so it cannot be edited. Contact the administration.', code: 'SITE_SUSPENDED' });
    }
    const current = await svc.loadVersion(site, site.draftVersionId);
    if (!current) return res.status(409).json({ error: 'Your site has no draft yet.', code: 'NO_DRAFT' });
    const version = await svc.createVersion(site, {
      html: current.html,
      css: current.css,
      js: current.js,
      pages: current.pages || [],
      manifest: await buildManifest(req.user.sub),
      source: 'sync',
      aiSummary: 'Refreshed the verified LMS data.',
      securityFlags: current.securityFlags || [],
      createdBy: req.user.sub,
    });
    await svc.setDraft(site, version._id);
    res.json(await studioState(site, req.user.sub));
  } catch (err) { next(err); }
}

async function restoreVersion(req, res, next) {
  try {
    const site = await ownSite(req);
    if (site.status === 'suspended') {
      return res.status(403).json({ error: 'Your site is suspended, so it cannot be edited. Contact the administration.', code: 'SITE_SUSPENDED' });
    }
    const version = await SiteVersion.findOne({ _id: req.body.versionId, siteId: site._id }).select('_id').lean();
    if (!version) return res.status(404).json({ error: 'That version was not found.', code: 'VERSION_NOT_FOUND' });
    await svc.setDraft(site, version._id);
    res.json(await studioState(site, req.user.sub));
  } catch (err) { next(err); }
}

async function listMessages(req, res, next) {
  try {
    const site = await ownSite(req);
    const messages = await SiteContactMessage.find({ siteId: site._id, studentId: req.user.sub }).sort({ createdAt: -1 }).limit(200).lean();
    res.json({
      messages: messages.map((m) => ({ id: String(m._id), name: m.name, email: m.email, message: m.message, page: m.page, createdAt: m.createdAt })),
    });
  } catch (err) { next(err); }
}

async function deleteMessage(req, res, next) {
  try {
    const result = await SiteContactMessage.deleteOne({ _id: req.params.id, studentId: req.user.sub });
    if (!result.deletedCount) return res.status(404).json({ error: 'Message not found', code: 'MESSAGE_NOT_FOUND' });
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function submitForApproval(req, res, next) {
  try {
    const site = await ownSite(req);
    if (site.status === 'suspended') {
      return res.status(403).json({ error: 'Your site is suspended. It cannot be submitted until the administration reinstates it.', code: 'SITE_SUSPENDED' });
    }
    if (!site.draftVersionId) return res.status(409).json({ error: 'Your site has no draft to submit.', code: 'NO_DRAFT' });
    if (site.status === 'pending_approval' && String(site.submittedVersionId) === String(site.draftVersionId)) {
      return res.json(await studioState(site, req.user.sub));
    }
    if (String(site.publishedVersionId) === String(site.draftVersionId) && site.status === 'published') {
      return res.status(409).json({ error: 'This version is already live. Make a change first.', code: 'ALREADY_LIVE' });
    }
    site.submittedAt = new Date();
    site.reviewNote = '';
    if (autoApprove()) {
      // Local testing only (STUDENT_SITES_AUTO_APPROVE, never in production): publish now, and say so in the log.
      const version = await svc.loadVersion(site, site.draftVersionId);
      site.status = 'published';
      site.publishedVersionId = site.draftVersionId;
      site.publishedAt = new Date();
      site.submittedVersionId = null;
      site.lastDecision = 'approve';
      await site.save();
      await SiteModerationLog.create({
        siteId: site._id, versionId: site.publishedVersionId, versionNumber: version?.versionNumber ?? null, adminId: req.user.sub,
        action: 'approve', note: 'Auto-approved: STUDENT_SITES_AUTO_APPROVE is on (local testing, no admin review).',
      });
    } else {
      site.status = 'pending_approval';
      site.submittedVersionId = site.draftVersionId;
      await site.save();
    }
    res.json(await studioState(site, req.user.sub));
  } catch (err) { next(err); }
}

module.exports = { getStudio, updateSlug, aiEdit, syncLms, restoreVersion, submitForApproval, listMessages, deleteMessage };
