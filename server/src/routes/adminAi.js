/** Admin AI assistant data (people lookup and records, AI teacher allocation). Mounted at /api/admin-ai. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const c = require('../controllers/adminAiController');

router.use(requireAuth, plainQuery);

// Any active admin; the controller checks the people permissions (all, or a coordinator's own department).
router.get('/people', requirePermission(), validate(
  query('q').isString().withMessage('is required').bail().trim().isLength({ min: 2, max: 80 }).withMessage('must be 2–80 characters'),
  oneOf('role', ['Student', 'Teacher'], { optional: true, location: query }),
  query('limit').optional().isInt({ min: 1, max: 25 }).withMessage('must be 1–25').toInt(),
), c.people);
router.get('/people/:id', requirePermission(), validate(idParam(), oneOf('view', ['sections'], { optional: true, location: query })), c.person);
router.get('/people/:id/pdf', requirePermission(), validate(idParam()), c.personPdf);

router.get('/allocation/gaps', requirePermission('admin.allocation.view', 'admin.allocation.manage'), validate(
  query('q').optional().isString().trim().isLength({ max: 80 }).withMessage('must be at most 80 characters'),
  query('limit').optional().isInt({ min: 1, max: 25 }).withMessage('must be 1–25').toInt(),
), c.gaps);
router.post('/allocation/assign', requirePermission('admin.allocation.manage'), validate(
  body(['offeringId', 'teacherId']).isMongoId().withMessage('must be a valid id'),
  oneOf('instructorRole', ['Primary', 'Assistant'], { optional: true }),
  body('overrideWorkload').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('overrideReason').optional().isString().withMessage('must be text').bail().trim().isLength({ max: 300 }).withMessage('must be at most 300 characters'),
), c.assign);

module.exports = router;
