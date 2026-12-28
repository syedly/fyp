/** Early warning (at-risk students). Mounted at /api/watch. Roles here; ownership and scope in the controller. */
const router = require('express').Router();
const { cacheGet } = require('../services/responseCache');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, query, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const { LEVELS } = require('../services/riskSignals');
const c = require('../controllers/academicWatchController');

const qId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');
const qLevel = oneOf('level', LEVELS, { optional: true, location: query });

router.use(requireAuth, plainQuery);

router.get('/me', requireRole('Student'), cacheGet(), c.myStanding);
router.get('/teacher', requireRole('Teacher'), validate(qId('offeringId'), qLevel), cacheGet(), c.teacherWatch);
router.get('/admin', requireRole('Admin'), validate(
  qId('facultyId'), qId('departmentId'), qId('programId'), qLevel,
  query('q').optional().isString().isLength({ max: 100 }).withMessage('must be at most 100 characters'),
  query('page').optional().isInt({ min: 1, max: 10000 }).withMessage('must be a page number'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('must be 1–100'),
), c.adminWatch);
router.post('/warnings', requireRole('Teacher', 'Admin'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'),
  body('studentIds').isArray({ min: 1, max: 500 }).withMessage('must be a list of 1–500 students'),
  body('studentIds.*').isMongoId().withMessage('must be a valid id'),
), c.sendWarnings);

module.exports = router;
