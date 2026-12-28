/**
 * Student sites: creating a site, saving immutable versions, the draft / submit / review rules, the per-student AI
 * edit limit, and the shapes the studio and the admin queue read.
 */
const mongoose = require('mongoose');
const StudentSite = require('../../models/StudentSite');
const SiteVersion = require('../../models/SiteVersion');
const AiUsage = require('../../models/AiUsage');
const User = require('../../models/User');
const { buildManifest } = require('./manifest');
const { starterBundle } = require('./starterTemplate');
const { renderSiteDocument } = require('./renderer');
const { sanitizeBundle } = require('./sanitizer');
const { suggestSlug } = require('./slug');
const { aiEditLimits } = require('./config');

const t = mongoose.trusted;
const HISTORY_LIMIT = 50;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

const idOf = (value) => (value ? String(value._id || value) : null);

/** Next version number for a site, then the version itself (a concurrent save just takes the next number). */
async function createVersion(site, fields) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const last = await SiteVersion.findOne({ siteId: site._id }).sort({ versionNumber: -1 }).select('versionNumber').lean();
    try {
      return await SiteVersion.create({ ...fields, siteId: site._id, versionNumber: (last?.versionNumber || 0) + 1 });
    } catch (err) {
      if (err.code !== 11000 || attempt === 2) throw err;
    }
  }
  throw httpError(500, 'Could not save the site version');
}

/** The student's site, created with the starter template (version 1) on first use. */
async function getOrCreateSite(studentId) {
  const existing = await StudentSite.findOne({ studentId });
  if (existing) return existing;
  const student = await User.findById(studentId).select('name role').lean();
  if (!student || student.role !== 'Student') throw httpError(403, 'Only students have a site', 'STUDENTS_ONLY');
  const slug = await suggestSlug(student.name, async (candidate) => Boolean(await StudentSite.exists({ slug: candidate })));
  let site;
  try {
    site = await StudentSite.create({ studentId, slug, title: `${student.name} · Portfolio`.slice(0, 120) });
  } catch (err) {
    if (err.code === 11000) {
      const raced = await StudentSite.findOne({ studentId });
      if (raced) return raced;
    }
    throw err;
  }
  const manifest = await buildManifest(studentId);
  const clean = sanitizeBundle(starterBundle());
  const version = await createVersion(site, {
    ...clean, manifest, source: 'starter', securityFlags: clean.flags, aiSummary: 'Starter portfolio template.', createdBy: studentId,
  });
  site.draftVersionId = version._id;
  await site.save();
  return site;
}

/**
 * Makes a version the student's draft. Editing while a submission waits for review withdraws it (back to draft),
 * so an admin can only ever approve the exact version that was submitted.
 */
async function setDraft(site, versionId) {
  site.draftVersionId = versionId;
  if (site.status === 'pending_approval') {
    site.status = 'draft';
    site.submittedVersionId = null;
    site.submittedAt = null;
  }
  await site.save();
  return site;
}

/** AI edits used in the last hour / day (failed ones count: they still cost an AI call). */
async function aiEditQuota(studentId) {
  const now = Date.now();
  const limits = aiEditLimits();
  const [lastHour, lastDay] = await Promise.all([
    AiUsage.countDocuments({ userId: studentId, feature: 'sites', status: t({ $in: ['ok', 'error'] }), createdAt: t({ $gte: new Date(now - 3600e3) }) }),
    AiUsage.countDocuments({ userId: studentId, feature: 'sites', status: t({ $in: ['ok', 'error'] }), createdAt: t({ $gte: new Date(now - 86400e3) }) }),
  ]);
  return {
    ...limits,
    usedHour: lastHour,
    usedDay: lastDay,
    remaining: Math.max(0, Math.min(limits.perHour - lastHour, limits.perDay - lastDay)),
  };
}

function versionSummary(version) {
  if (!version) return null;
  const flags = version.securityFlags || [];
  return {
    id: idOf(version),
    versionNumber: version.versionNumber,
    source: version.source,
    promptUsed: version.promptUsed || '',
    aiSummary: version.aiSummary || '',
    restoredFromVersion: version.restoredFromVersion ?? null,
    createdAt: version.createdAt,
    flagCount: flags.length,
    warningCount: flags.filter((flag) => flag.severity !== 'removed').length,
    pageCount: 1 + (version.pages?.length || 0),
  };
}

/** A version with a sandbox-ready preview of its home page and of every extra page. */
function versionDetail(version, site) {
  if (!version) return null;
  const render = (page) => renderSiteDocument({
    html: version.html, css: version.css, js: version.js, pages: version.pages, manifest: version.manifest,
    title: site.title, page, preview: true,
  }).document;
  return {
    ...versionSummary(version),
    securityFlags: version.securityFlags || [],
    manifest: version.manifest,
    previewHtml: render(''),
    pages: (version.pages || []).map((page) => ({ slug: page.slug, title: page.title, previewHtml: render(page.slug) })),
    sizes: {
      html: Buffer.byteLength(version.html || '', 'utf8'),
      pages: (version.pages || []).reduce((total, page) => total + Buffer.byteLength(page.html || '', 'utf8'), 0),
      css: Buffer.byteLength(version.css || '', 'utf8'),
      js: Buffer.byteLength(version.js || '', 'utf8'),
    },
  };
}

function siteSummary(site) {
  return {
    id: idOf(site),
    slug: site.slug,
    title: site.title,
    status: site.status,
    reviewNote: site.reviewNote || '',
    lastDecision: site.lastDecision || null,
    draftVersionId: idOf(site.draftVersionId),
    submittedVersionId: idOf(site.submittedVersionId),
    publishedVersionId: idOf(site.publishedVersionId),
    submittedAt: site.submittedAt,
    publishedAt: site.publishedAt,
    isLive: Boolean(site.publishedVersionId) && site.status !== 'suspended',
    livePath: `/org/${site.slug}/`,
    updatedAt: site.updatedAt,
  };
}

async function loadVersion(site, versionId) {
  if (!versionId) return null;
  return SiteVersion.findOne({ _id: versionId, siteId: site._id }).lean();
}

async function history(site, limit = HISTORY_LIMIT) {
  const rows = await SiteVersion.find({ siteId: site._id })
    .select('versionNumber source promptUsed aiSummary restoredFromVersion createdAt securityFlags pages.slug')
    .sort({ versionNumber: -1 }).limit(limit).lean();
  return rows.map(versionSummary);
}

module.exports = {
  httpError, createVersion, getOrCreateSite, setDraft, aiEditQuota, versionSummary, versionDetail, siteSummary,
  loadVersion, history,
};
