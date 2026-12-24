/**
 * AI features (spec v2 Phase 13). Mounted at /api/ai. Each AI call is checked against the Super Admin's AI
 * settings (requireAi) and logged; teachers only touch their own drafts and courses, students only their own report.
 */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { aiLimiter } = require('../middleware/rateLimiter');
const { validate, body, query, idParam, text, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const { requireAi, GROUP_FEATURES } = require('../services/aiPolicy');
const c = require('../controllers/aiFeaturesController');

router.use(requireAuth, plainQuery);

router.get('/me', c.me);
router.post('/chat-token', requireAi('chat'), c.chatToken);

/* Super Admin (or holders of admin.ai.*) */
const groupRules = Object.entries(GROUP_FEATURES).flatMap(([g, list]) => [
  body(`${g}.enabled`).optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body(`${g}.features`).optional().isArray({ max: 10 }).withMessage('must be a list'),
  body(`${g}.features.*`).isIn(list).withMessage(`must be one of ${list.join(', ')}`),
]);
router.get('/policy', requirePermission('admin.ai.manage', 'admin.ai.usage'), c.getPolicy);
router.put('/policy', requirePermission('admin.ai.manage'), validate(oneOf('publish', ['review', 'direct'], { optional: true }), ...groupRules), c.updatePolicy);
const usageRules = [
  oneOf('feature', ['quiz', 'assistant', 'practice', 'reports', 'chat'], { optional: true, location: query }),
  oneOf('role', ['Teacher', 'Student', 'SubAdmin', 'SuperAdmin'], { optional: true, location: query }),
  oneOf('status', ['ok', 'error', 'blocked'], { optional: true, location: query }),
  query('userId').optional().isMongoId(), query('from').optional().isISO8601(), query('to').optional().isISO8601(),
  query('page').optional().isInt({ min: 1, max: 10000 }), query('limit').optional().isInt({ min: 1, max: 100 }),
];
router.get('/usage', requirePermission('admin.ai.usage', 'admin.ai.manage'), validate(usageRules), c.usage);
router.get('/usage/export', requirePermission('admin.ai.usage', 'admin.ai.manage'), validate(usageRules), c.usageCsv);

/* Teacher assistant */
const teacher = requireRole('Teacher');
router.post('/assistant', teacher, requireAi('assistant'), aiLimiter, validate(
  oneOf('kind', ['mcq', 'short', 'long', 'assignment', 'outline', 'lesson-plan', 'paper', 'custom']), text('topic', { min: 2, max: 300 }),
  text('instructions', { min: 0, max: 2000, optional: true }), oneOf('difficulty', ['easy', 'medium', 'hard', 'mixed'], { optional: true }),
  body('count').optional().isInt({ min: 1, max: 40 }).withMessage('must be 1–40').toInt(),
  body('totalMarks').optional({ values: 'falsy' }).isInt({ min: 1, max: 300 }).withMessage('must be 1–300').toInt(),
  body('minutes').optional({ values: 'falsy' }).isInt({ min: 10, max: 300 }).withMessage('must be 10–300').toInt(),
  body('offeringId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  text('subject', { min: 0, max: 200, optional: true }), text('level', { min: 0, max: 120, optional: true }),
), c.generateDraft);
router.get('/assistant/options', teacher, c.assistantOptions);
router.get('/drafts', teacher, validate(oneOf('status', ['Draft', 'Approved', 'Published', 'Discarded'], { optional: true, location: query })), c.myDrafts);
router.get('/drafts/:id', teacher, validate(idParam()), c.getDraft);
router.patch('/drafts/:id', teacher, validate(idParam(), text('title', { max: 200, optional: true }), body('items').optional().isArray({ min: 1, max: 80 })), c.updateDraft);
router.post('/drafts/:id/status', teacher, validate(idParam(), oneOf('status', ['Approved', 'Discarded'])), c.setDraftStatus);
router.post('/drafts/:id/publish', teacher, validate(
  idParam(), oneOf('as', ['quiz', 'assignment']), body('courseId').isMongoId().withMessage('must be a valid id'),
  body('dueAt').optional().isISO8601().withMessage('must be a date'), body('totalMarks').optional({ values: 'falsy' }).isInt({ min: 1, max: 1000 }).toInt(),
), c.publishDraft);
router.get('/drafts/:id/pdf', teacher, validate(idParam(), oneOf('answers', ['0', '1'], { optional: true, location: query })), c.draftPdf);

/* Student: My Reports */
const student = requireRole('Student');
router.get('/my-report', student, c.myReport);
router.post('/my-report', student, requireAi('reports'), aiLimiter, c.generateMyReport);

module.exports = router;
