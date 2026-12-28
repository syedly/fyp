/** Teacher Course Assignment. Mounted at /api/teacher-assignments. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const c = require('../controllers/teacherAssignmentController');
const { cacheGet } = require('../services/responseCache');

router.use(requireAuth, plainQuery);

const VIEW = ['admin.allocation.view', 'admin.allocation.manage'];
// The Course Offerings form uses the same faculty-aware lookups (structure, curriculum courses, eligible teachers).
const LOOKUP = [...VIEW, 'admin.offerings.view', 'admin.offerings.create', 'admin.offerings.edit'];
const mongoQ = (f) => query(f).isMongoId().withMessage('must be a valid id');

// A teacher reads their own assignments; nobody else's.
router.get('/my', requireRole('Teacher'), cacheGet(), c.mine);

router.get('/options', requirePermission(...LOOKUP), c.options);
router.get('/courses', requirePermission(...LOOKUP), validate(
  mongoQ('semesterId'), mongoQ('programId'),
  query('semesterNumber').isInt({ min: 1, max: 20 }).withMessage('must be a whole number from 1 to 20').toInt(),
), c.courses);
router.get('/teachers', requirePermission(...LOOKUP), validate(
  mongoQ('catalogCourseId'),
  query('q').optional().isString().isLength({ max: 80 }).withMessage('must be at most 80 characters'),
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('must be a page number').toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('must be 1–50').toInt(),
), c.teachers);
router.get('/teachers/:id/workload', requirePermission(...VIEW), validate(idParam('id')), c.workload);

router.post('/', requirePermission('admin.allocation.manage'), validate(
  body(['semesterId', 'sectionId', 'catalogCourseId', 'teacherId']).isMongoId().withMessage('must be a valid id'),
  oneOf('instructorRole', ['Primary', 'Assistant'], { optional: true }),
  body('overrideWorkload').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('overrideReason').optional().isString().withMessage('must be text').bail().trim().isLength({ max: 300 }).withMessage('must be at most 300 characters'),
), c.assign);
router.delete('/:id', requirePermission('admin.allocation.manage'), validate(idParam('id')), c.cancel);

module.exports = router;
