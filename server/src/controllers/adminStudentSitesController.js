/**
 * AI Site Studio, admin side (route guard: requirePermission('admin.sites.moderate'); the Super Admin always
 * passes). Admins review the exact submitted version next to what is live now, then approve, reject, request
 * changes, or suspend (an immediate takedown: /org/<slug> stops serving on the next request).
 */
const mongoose = require('mongoose');
const StudentSite = require('../models/StudentSite');
const SiteVersion = require('../models/SiteVersion');
const SiteModerationLog = require('../models/SiteModerationLog');
const User = require('../models/User');
const { notify } = require('../services/notify');
const svc = require('../services/studentSites/siteService');

const t = mongoose.trusted;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function listSites(req, res, next) {
  try {
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status);
    const q = String(req.query.q || '').trim();
    if (q) {
      const pattern = new RegExp(escapeRegex(q.slice(0, 60)), 'i');
      const students = await User.find({ role: 'Student', name: t(pattern) }).select('_id').limit(200).lean();
      filter.$or = t([{ slug: t(pattern) }, { studentId: t({ $in: students.map((s) => s._id) }) }]);
    }
    const sites = await StudentSite.find(filter).sort({ submittedAt: -1, updatedAt: -1 }).limit(200).lean();
    const reviewIds = sites.map((s) => s.submittedVersionId || s.draftVersionId).filter(Boolean);
    const [students, versions, counts] = await Promise.all([
      User.find({ _id: t({ $in: sites.map((s) => s.studentId) }) }).select('name rollNumber').lean(),
      SiteVersion.find({ _id: t({ $in: reviewIds }) }).select('versionNumber securityFlags').lean(),
      StudentSite.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    const studentOf = new Map(students.map((s) => [String(s._id), s]));
    const versionOf = new Map(versions.map((v) => [String(v._id), v]));
    res.json({
      counts: Object.fromEntries(counts.map((row) => [row._id, row.n])),
      sites: sites.map((site) => {
        const review = versionOf.get(String(site.submittedVersionId || site.draftVersionId));
        const flags = review?.securityFlags || [];
        return {
          ...svc.siteSummary(site),
          student: { id: String(site.studentId), name: studentOf.get(String(site.studentId))?.name || 'Former student', rollNumber: studentOf.get(String(site.studentId))?.rollNumber || '' },
          reviewVersionNumber: review?.versionNumber ?? null,
          securityFlagCount: flags.length,
          securityWarningCount: flags.filter((flag) => flag.severity !== 'removed').length,
        };
      }),
    });
  } catch (err) { next(err); }
}

async function getSite(req, res, next) {
  try {
    const site = await StudentSite.findById(req.params.siteId).lean();
    if (!site) return res.status(404).json({ error: 'Site not found', code: 'SITE_NOT_FOUND' });
    const [student, review, live, versions, decisions] = await Promise.all([
      User.findById(site.studentId).select('name rollNumber').lean(),
      svc.loadVersion(site, site.submittedVersionId || site.draftVersionId),
      svc.loadVersion(site, site.publishedVersionId),
      svc.history(site, 30),
      SiteModerationLog.find({ siteId: site._id }).sort({ createdAt: -1 }).limit(30).lean(),
    ]);
    const admins = await User.find({ _id: t({ $in: decisions.map((d) => d.adminId) }) }).select('name').lean();
    const adminName = new Map(admins.map((a) => [String(a._id), a.name]));
    res.json({
      site: svc.siteSummary(site),
      student: { id: String(site.studentId), name: student?.name || 'Former student', rollNumber: student?.rollNumber || '' },
      review: svc.versionDetail(review, site),
      reviewIsSubmission: Boolean(site.submittedVersionId),
      live: svc.versionDetail(live, site),
      history: versions,
      decisions: decisions.map((d) => ({
        id: String(d._id), action: d.action, note: d.note, versionNumber: d.versionNumber, createdAt: d.createdAt,
        admin: adminName.get(String(d.adminId)) || 'Admin',
      })),
    });
  } catch (err) { next(err); }
}

const DECISION_TEXT = {
  approve: ['Your site is live', 'An administrator approved your site. It is now public.'],
  reject: ['Your site was not approved', 'An administrator rejected your site submission. See the note in the AI Site Studio.'],
  request_changes: ['Changes requested on your site', 'An administrator asked for changes before your site can go live. See the note in the AI Site Studio.'],
  suspend: ['Your site was taken offline', 'An administrator suspended your site. It is no longer public.'],
};

async function decide(req, res, next) {
  try {
    const { action } = req.body;
    const note = String(req.body.note || '').trim();
    const site = await StudentSite.findById(req.params.siteId);
    if (!site) return res.status(404).json({ error: 'Site not found', code: 'SITE_NOT_FOUND' });

    let versionId = null;
    if (action === 'approve') {
      versionId = String(req.body.versionId || '');
      const pending = site.status === 'pending_approval' && versionId === String(site.submittedVersionId);
      const reinstate = site.status === 'suspended' && [String(site.publishedVersionId), String(site.submittedVersionId)].includes(versionId);
      if (!pending && !reinstate) {
        return res.status(409).json({
          error: site.status === 'pending_approval'
            ? 'That is not the version the student submitted. Reload the review and approve the submitted version.'
            : 'Only a submitted version (or a suspended site\'s own version) can be approved.',
          code: 'VERSION_MISMATCH',
        });
      }
      if (!(await SiteVersion.exists({ _id: versionId, siteId: site._id }))) {
        return res.status(404).json({ error: 'Version not found', code: 'VERSION_NOT_FOUND' });
      }
      site.publishedVersionId = versionId;
      site.status = 'published';
      site.publishedAt = new Date();
      site.submittedVersionId = null;
      site.reviewNote = note;
    } else if (action === 'reject' || action === 'request_changes') {
      if (site.status !== 'pending_approval') {
        return res.status(409).json({ error: 'Only a site waiting for approval can be rejected or sent back.', code: 'NOT_PENDING' });
      }
      if (note.length < 3) return res.status(400).json({ error: 'Add a note for the student explaining why.', code: 'NOTE_REQUIRED' });
      versionId = String(site.submittedVersionId);
      site.status = 'rejected';
      site.submittedVersionId = null;
      site.reviewNote = note;
    } else if (action === 'suspend') {
      if (note.length < 3) return res.status(400).json({ error: 'Add a note explaining the suspension.', code: 'NOTE_REQUIRED' });
      versionId = site.publishedVersionId ? String(site.publishedVersionId) : null;
      site.status = 'suspended';
      site.reviewNote = note;
    } else {
      return res.status(400).json({ error: 'Unknown decision', code: 'VALIDATION_ERROR' });
    }
    site.lastDecision = action;
    await site.save();

    const version = versionId ? await SiteVersion.findById(versionId).select('versionNumber').lean() : null;
    await SiteModerationLog.create({
      siteId: site._id, versionId, versionNumber: version?.versionNumber ?? null, adminId: req.user.sub, action, note,
    });
    const [title, body] = DECISION_TEXT[action];
    notify(req.app.get('io'), [site.studentId], { type: 'site', title, body: note ? `${body} Note: ${note}`.slice(0, 1000) : body, link: '/studio' });
    req.params.siteId = String(site._id);
    return getSite(req, res, next);
  } catch (err) { next(err); }
}

module.exports = { listSites, getSite, decide };
