/**
 * AI Site Studio API.
 *  - /api/site-studio/*           the signed-in student's own site (role Student only)
 *  - /api/admin/student-sites/*   the moderation queue (permission admin.sites.moderate; Super Admin always)
 * Everything answers 404 while STUDENT_SITES_ENABLED is not "true".
 */
const express = require('express');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { requireAi } = require('../services/aiPolicy');
const { validate, body, query, idParam, oneOf } = require('../middleware/validate');
const { sitesEnabled, LIMITS } = require('../services/studentSites/config');
const studio = require('../controllers/siteStudioController');
const admin = require('../controllers/adminStudentSitesController');
const SiteModerationLog = require('../models/SiteModerationLog');
const StudentSite = require('../models/StudentSite');

function featureGate(req, res, next) {
  if (!sitesEnabled()) return res.status(404).json({ error: 'Student sites are not enabled.', code: 'SITES_DISABLED' });
  return next();
}

const studioRouter = express.Router();
studioRouter.use(featureGate, requireAuth, requireRole('Student'));
studioRouter.get('/', studio.getStudio);
studioRouter.post('/slug', validate(
  body('slug').isString().withMessage('is required').bail().trim().isLength({ min: 3, max: 40 }).withMessage('must be 3–40 characters'),
), studio.updateSlug);
// The Super Admin's AI settings can turn the feature off for students ("sites"); STUDENT_SITES_AI_ENABLED too.
studioRouter.post('/ai-edit', requireAi('sites'), validate(
  body('prompt').isString().withMessage('is required').bail().trim()
    .isLength({ min: 1, max: LIMITS.promptChars }).withMessage(`must be 1–${LIMITS.promptChars} characters`),
), studio.aiEdit);
studioRouter.post('/sync-lms', studio.syncLms);
studioRouter.post('/restore', validate(
  body('versionId').isMongoId().withMessage('must be a valid version id'),
), studio.restoreVersion);
studioRouter.post('/submit', studio.submitForApproval);
studioRouter.get('/messages', studio.listMessages);
studioRouter.delete('/messages/:id', validate(idParam()), studio.deleteMessage);

const adminRouter = express.Router();
adminRouter.use(featureGate, requireAuth, requirePermission('admin.sites.moderate'));
adminRouter.get('/', validate(
  oneOf('status', StudentSite.STATUSES, { optional: true, location: query }),
  query('q').optional().isString().isLength({ max: 60 }).withMessage('is too long'),
), admin.listSites);
adminRouter.get('/:siteId', validate(idParam('siteId')), admin.getSite);
adminRouter.post('/:siteId/decision', validate(
  idParam('siteId'),
  oneOf('action', SiteModerationLog.ACTIONS),
  body('note').optional().isString().isLength({ max: 2000 }).withMessage('must be at most 2000 characters'),
  body('versionId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid version id'),
), admin.decide);

module.exports = { studioRouter, adminRouter, featureGate };
